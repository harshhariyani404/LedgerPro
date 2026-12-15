const WeeklyReport = require('../models/WeeklyReport');
const Record = require('../models/Record');
const Settlement = require('../models/Settlement');
const Partner = require('../models/Partner');
const PartnerTransfer = require('../models/PartnerTransfer');
const Client = require('../models/Client');
const { getOrCreateSettings } = require('./settingsService');
const {
  computeRecordPayTake,
  computeAmountPayTake,
  computeRemainingRatio,
  computeRecordPartnerTransfers,
} = require('./calculationEngine');
const { AppError } = require('../middleware/errorHandler');

function round2(n) {
  return Number(Number(n || 0).toFixed(2));
}

function toUtcDateKey(dateObj) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatReadableUtcDate(dateObj) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dd = String(dateObj.getUTCDate()).padStart(2, '0');
  const mon = months[dateObj.getUTCMonth()];
  const yyyy = dateObj.getUTCFullYear();
  return `${dd} ${mon} ${yyyy}`;
}

/**
 * Given any date or weekKey ("YYYY-MM-DD_YYYY-MM-DD"), returns the Monday-to-Monday UTC window:
 * [weekStartDate (Monday 00:00:00Z), weekEndDate (Next Monday 00:00:00Z))
 */
function resolveMondayWeekBounds(dateOrWeekKey) {
  let raw = dateOrWeekKey;
  if (typeof raw === 'string' && raw.includes('_')) {
    raw = raw.split('_')[0];
  }
  const base = raw ? new Date(raw) : new Date();
  if (Number.isNaN(base.getTime())) {
    throw new AppError('Invalid date for weekly report.', 400);
  }
  const utcMidnight = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  const utcDay = utcMidnight.getUTCDay(); // 0=Sun, 1=Mon, ...
  const diffToMonday = (utcDay + 6) % 7;
  const weekStartDate = new Date(utcMidnight.getTime() - diffToMonday * 86400000);
  const weekEndDate = new Date(weekStartDate.getTime() + 7 * 86400000);
  const weekKey = `${toUtcDateKey(weekStartDate)}_${toUtcDateKey(weekEndDate)}`;
  const label = `${formatReadableUtcDate(weekStartDate)} – ${formatReadableUtcDate(weekEndDate)} (Mon–Mon)`;
  return { weekKey, weekStartDate, weekEndDate, label };
}

function getRecordSplits(r) {
  if (Array.isArray(r.partnerSplits) && r.partnerSplits.length > 0) {
    return r.partnerSplits.map((sp) => ({
      partnerId: String(sp.partner?._id || sp.partner || ''),
      partnerName: sp.partnerNameSnapshot || 'Partner',
      sharePercentage: Number(sp.sharePercentage || 0),
      shareAmount: Number(sp.shareAmount || 0),
    }));
  }
  if (r.partner) {
    return [
      {
        partnerId: String(r.partner?._id || r.partner),
        partnerName: r.partnerNameSnapshot || 'Partner',
        sharePercentage: Number(r.partnerSharePercentage || 0),
        shareAmount: Number(r.partnerShareAmount || 0),
      },
    ];
  }
  return [];
}

async function computeAndSaveWeeklyReport(dateOrWeekKey, { site = '', persist = true } = {}) {
  const { weekKey, weekStartDate, weekEndDate, label } = resolveMondayWeekBounds(dateOrWeekKey);
  const settings = await getOrCreateSettings();
  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const cleanSite = String(site || '').trim();

  const [records, rawSettlements, transfers, allPartners] = await Promise.all([
    Record.find({
      isDeleted: false,
      startDate: { $gte: weekStartDate, $lt: weekEndDate },
      ...(cleanSite ? { site: cleanSite } : {}),
    })
      .populate('client', 'clientName username status')
      .lean(),
    Settlement.find({
      newStatus: { $ne: 'CANCELLED' },
      settlementDate: { $gte: weekStartDate, $lt: weekEndDate },
    })
      .populate('client', 'clientName username status')
      .populate('record', 'site')
      .lean(),
    PartnerTransfer.find({
      isDeleted: false,
      transferDate: { $gte: weekStartDate, $lt: weekEndDate },
    }).lean(),
    Partner.find({ isDeleted: false }).select('partnerName username').lean(),
  ]);

  const settlements = cleanSite
    ? rawSettlements.filter((s) => s.record?.site === cleanSite)
    : rawSettlements;

  const partnerMetaMap = new Map(allPartners.map((p) => [String(p._id), p]));

  // Look up client statuses for any clients mentioned only in settlements
  const clientIds = Array.from(
    new Set([
      ...records.map((r) => r.client?._id || r.client).filter(Boolean).map(String),
      ...settlements.map((s) => s.client?._id || s.client).filter(Boolean).map(String),
    ])
  );
  const clientDocs = clientIds.length
    ? await Client.find({ _id: { $in: clientIds }, isDeleted: false }).select('clientName username status').lean()
    : [];
  const clientMetaMap = new Map(clientDocs.map((c) => [String(c._id), c]));

  const clientMap = new Map();
  const ensureClientBucket = ({ clientId, clientName, username, clientStatus, site }) => {
    const key = clientId ? `id:${clientId}` : `user:${String(username || '').trim().toLowerCase()}`;
    if (!clientMap.has(key)) {
      const meta = clientId ? clientMetaMap.get(String(clientId)) : null;
      clientMap.set(key, {
        clientId: clientId || null,
        clientName: meta?.clientName || clientName || username || 'Unknown',
        username: meta?.username || username || '',
        clientStatus: meta?.status || clientStatus || 'active',
        siteSet: new Set(),
        partnerLabels: new Set(),
        recordCount: 0,
        totalCredit: 0,
        availablePoints: 0,
        finalPoints: 0,
        ourShareAmount: 0,
        settledAmount: 0,
        settledToUser: 0,
        settledFromUser: 0,
        pendingLena: 0,
        pendingDena: 0,
      });
    }
    const b = clientMap.get(key);
    if (site) b.siteSet.add(site);
    return b;
  };

  const partnerMap = new Map();
  const ensurePartnerBucket = (partnerId, partnerName = '') => {
    const pid = String(partnerId);
    if (!partnerMap.has(pid)) {
      const meta = partnerMetaMap.get(pid);
      partnerMap.set(pid, {
        partnerId: pid,
        partnerName: meta?.partnerName || partnerName || 'Partner',
        username: meta?.username || '',
        clientKeys: new Set(),
        recordCount: 0,
        totalExpectedShare: 0,
        earnedFromClients: 0,
        paidToClients: 0,
        pendingLena: 0,
        pendingDena: 0,
        interPartnerLena: 0,
        interPartnerDena: 0,
      });
    }
    return partnerMap.get(pid);
  };

  let totalCredit = 0;
  let totalAvailablePoints = 0;
  let totalFinalPoints = 0;
  let totalOurShareAmount = 0;
  let totalLenaPending = 0;
  let totalDenaPending = 0;

  for (const r of records) {
    const cid = r.client?._id ? String(r.client._id) : r.client ? String(r.client) : null;
    const cb = ensureClientBucket({
      clientId: cid,
      clientName: r.client?.clientName || r.clientNameSnapshot || r.username,
      username: r.username,
      clientStatus: r.client?.status || 'active',
      site: r.site,
    });
    const pt = computeRecordPayTake(r, convention);
    const cr = Number(r.totalCredit || 0);
    const av = Number(r.availablePoints || 0);
    const fp = Number(r.finalPoints || 0);
    const share = Number(r.ourShareAmount || 0);

    cb.recordCount += 1;
    cb.totalCredit += cr;
    cb.availablePoints += av;
    cb.finalPoints += fp;
    cb.ourShareAmount += share;
    if (pt.direction === 'TAKE_FROM_CLIENT') {
      cb.pendingLena += pt.amount;
      totalLenaPending += pt.amount;
    } else if (pt.direction === 'PAY_TO_CLIENT') {
      cb.pendingDena += pt.amount;
      totalDenaPending += pt.amount;
    }

    totalCredit += cr;
    totalAvailablePoints += av;
    totalFinalPoints += fp;
    totalOurShareAmount += share;

    const splits = getRecordSplits(r);
    const ratio = computeRemainingRatio(r);
    const isUnsettled = (r.settlementStatus === 'PENDING' || r.settlementStatus === 'HOLD') && ratio > 0;

    for (const sp of splits) {
      if (!sp.partnerId) continue;
      cb.partnerLabels.add(`${sp.partnerName} (${sp.sharePercentage}%)`);
      const pb = ensurePartnerBucket(sp.partnerId, sp.partnerName);
      pb.recordCount += 1;
      pb.clientKeys.add(cid || r.username);
      if (r.settlementStatus !== 'CANCELLED') {
        pb.totalExpectedShare += sp.shareAmount;
      }
      if (isUnsettled) {
        const pPt = computeAmountPayTake(sp.shareAmount * ratio, convention, r.settlementStatus);
        if (pPt.direction === 'TAKE_FROM_CLIENT') pb.pendingLena += pPt.amount;
        if (pPt.direction === 'PAY_TO_CLIENT') pb.pendingDena += pPt.amount;
      }
    }
  }

  let totalSettledAmount = 0;
  const methodAggMap = new Map();
  const settlementRows = [];

  for (const s of settlements) {
    const amt = Number(s.paymentAmount || s.settledAmount || 0);
    if (amt <= 0) continue;
    totalSettledAmount += amt;

    const cid = s.client?._id ? String(s.client._id) : s.client ? String(s.client) : null;
    const cb = ensureClientBucket({
      clientId: cid,
      clientName: s.client?.clientName || s.username,
      username: s.username,
      clientStatus: s.client?.status || 'active',
    });
    cb.settledAmount += amt;
    if (s.direction === 'PAY_TO_CLIENT') {
      cb.settledToUser += amt;
    } else if (s.direction === 'TAKE_FROM_CLIENT') {
      cb.settledFromUser += amt;
    }

    const fmtKey = `${s.paymentFormat || 'MONEY'}|${s.paymentMethod || 'Unspecified'}`;
    if (!methodAggMap.has(fmtKey)) {
      methodAggMap.set(fmtKey, {
        paymentFormat: s.paymentFormat || 'MONEY',
        paymentMethod: s.paymentMethod || 'Unspecified',
        count: 0,
        totalAmount: 0,
      });
    }
    const pm = methodAggMap.get(fmtKey);
    pm.count += 1;
    pm.totalAmount = round2(pm.totalAmount + amt);

    for (const pp of s.partnerPayouts || []) {
      const pid = pp.partner ? String(pp.partner) : '';
      if (!pid) continue;
      const pb = ensurePartnerBucket(pid, pp.partnerName);
      pb.clientKeys.add(cid || s.username);
      if (pp.role === 'PARTNER_PAYS') {
        pb.paidToClients += Number(pp.amount || 0);
      } else {
        pb.earnedFromClients += Number(pp.amount || 0);
      }
    }

    // Inter-partner obligations generated from settled multi-partner cash handling this week
    if (s.handledByPartner && Array.isArray(s.partnerPayouts) && s.partnerPayouts.length > 1) {
      const trs = computeRecordPartnerTransfers({
        partnerSplits: s.partnerPayouts,
        handledByPartner: s.handledByPartner,
        handledByPartnerName: s.handledByPartnerName,
        direction: s.direction,
      });
      for (const tr of trs) {
        const fromB = ensurePartnerBucket(tr.fromPartnerId, tr.fromPartnerName);
        const toB = ensurePartnerBucket(tr.toPartnerId, tr.toPartnerName);
        fromB.interPartnerDena += tr.amount;
        toB.interPartnerLena += tr.amount;
      }
    }

    settlementRows.push({
      settlementDate: s.settlementDate || s.createdAt,
      username: s.username || '',
      amount: round2(amt),
      direction: s.direction || '',
      paymentFormat: s.paymentFormat || '',
      paymentMethod: s.paymentMethod || '',
      notes: s.notes || '',
    });
  }

  for (const t of transfers) {
    const amt = Number(t.amount || 0);
    if (amt <= 0) continue;
    const fromB = ensurePartnerBucket(t.fromPartner, t.fromPartnerName);
    const toB = ensurePartnerBucket(t.toPartner, t.toPartnerName);
    fromB.interPartnerDena = Math.max(0, round2(fromB.interPartnerDena - amt));
    toB.interPartnerLena = Math.max(0, round2(toB.interPartnerLena - amt));
  }

  const clientBreakdown = Array.from(clientMap.values())
    .map((c) => {
      const net = c.pendingDena - c.pendingLena;
      return {
        clientId: c.clientId,
        clientName: c.clientName,
        username: c.username,
        clientStatus: c.clientStatus,
        site: Array.from(c.siteSet).join(', '),
        partnersText: Array.from(c.partnerLabels).join(', '),
        recordCount: c.recordCount,
        totalCredit: round2(c.totalCredit),
        availablePoints: round2(c.availablePoints),
        finalPoints: round2(c.finalPoints),
        ourShareAmount: round2(c.ourShareAmount),
        settledAmount: round2(c.settledAmount),
        settledToUser: round2(c.settledToUser),
        settledFromUser: round2(c.settledFromUser),
        pendingLena: round2(c.pendingLena),
        pendingDena: round2(c.pendingDena),
        netDirection: Math.abs(net) < 0.0001 ? 'SETTLED' : net > 0 ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT',
        netAmount: round2(Math.abs(net)),
      };
    })
    .sort((a, b) => b.netAmount - a.netAmount || b.settledAmount - a.settledAmount || a.clientName.localeCompare(b.clientName));

  let totalPartnerEarned = 0;
  let totalPartnerPaid = 0;
  const partnerBreakdown = Array.from(partnerMap.values())
    .map((p) => {
      const earned = round2(p.earnedFromClients);
      const paid = round2(p.paidToClients);
      const netEarned = round2(earned - paid);
      totalPartnerEarned += earned;
      totalPartnerPaid += paid;
      const interNet = round2(p.interPartnerLena - p.interPartnerDena);
      return {
        partnerId: p.partnerId,
        partnerName: p.partnerName,
        username: p.username,
        clientCount: p.clientKeys.size,
        recordCount: p.recordCount,
        totalExpectedShare: round2(p.totalExpectedShare),
        earnedFromClients: earned,
        paidToClients: paid,
        netEarned,
        pendingLena: round2(p.pendingLena),
        pendingDena: round2(p.pendingDena),
        interPartnerLena: round2(p.interPartnerLena),
        interPartnerDena: round2(p.interPartnerDena),
        interPartnerNet: interNet,
      };
    })
    .sort((a, b) => b.netEarned - a.netEarned || b.totalExpectedShare - a.totalExpectedShare || a.partnerName.localeCompare(b.partnerName));

  const payload = {
    weekKey,
    weekStartDate,
    weekEndDate,
    label: cleanSite ? `${label} • ${cleanSite}` : label,
    summary: {
      totalClients: clientBreakdown.length,
      totalPartners: partnerBreakdown.length,
      totalRecords: records.length,
      totalCredit: round2(totalCredit),
      totalAvailablePoints: round2(totalAvailablePoints),
      totalFinalPoints: round2(totalFinalPoints),
      totalOurShareAmount: round2(totalOurShareAmount),
      totalSettledAmount: round2(totalSettledAmount),
      settlementCount: settlementRows.length,
      totalLenaPending: round2(totalLenaPending),
      totalDenaPending: round2(totalDenaPending),
      totalPartnerEarned: round2(totalPartnerEarned),
      totalPartnerPaid: round2(totalPartnerPaid),
      totalPartnerNetEarned: round2(totalPartnerEarned - totalPartnerPaid),
    },
    clientBreakdown,
    partnerBreakdown,
    paymentMethodBreakdown: Array.from(methodAggMap.values()).sort((a, b) => b.totalAmount - a.totalAmount),
    settlements: settlementRows.sort(
      (a, b) => new Date(b.settlementDate) - new Date(a.settlementDate)
    ),
    generatedAt: new Date(),
  };

  if (!persist || cleanSite) {
    return payload;
  }

  try {
    const doc = await WeeklyReport.findOneAndUpdate(
      { weekKey },
      { $set: payload },
      { upsert: true, new: true }
    ).lean();
    return doc;
  } catch (err) {
    if (err?.code === 11000) {
      return WeeklyReport.findOneAndUpdate(
        { weekKey },
        { $set: payload },
        { new: true }
      ).lean();
    }
    throw err;
  }
}

let activeAllSitesSyncPromise = null;

/**
 * Finds all Monday-to-Monday weeks that have any Record, Settlement, or PartnerTransfer
 * (plus the current week) and stores/refreshes their WeeklyReport snapshots.
 */
async function syncAllWeeklyReports({ site = '' } = {}) {
  const cleanSite = String(site || '').trim();
  if (!cleanSite && activeAllSitesSyncPromise) {
    return activeAllSitesSyncPromise;
  }
  const runSync = (async () => {
    const [recDates, setDates, trDates] = await Promise.all([
      Record.find({ isDeleted: false, ...(cleanSite ? { site: cleanSite } : {}) })
        .select('startDate')
        .lean(),
      Settlement.find({ newStatus: { $ne: 'CANCELLED' } })
        .select('settlementDate')
        .lean(),
      PartnerTransfer.find({ isDeleted: false }).select('transferDate').lean(),
    ]);

    const weekMap = new Map();
    const addDate = (d) => {
      if (!d) return;
      const { weekKey, weekStartDate } = resolveMondayWeekBounds(d);
      if (!weekMap.has(weekKey)) weekMap.set(weekKey, weekStartDate);
    };

    addDate(new Date()); // always include current week
    recDates.forEach((r) => addDate(r.startDate));
    if (!cleanSite) {
      setDates.forEach((s) => addDate(s.settlementDate));
      trDates.forEach((t) => addDate(t.transferDate));
    }

    const results = [];
    for (const [, weekStartDate] of weekMap.entries()) {
      const doc = await computeAndSaveWeeklyReport(weekStartDate, {
        site: cleanSite,
        persist: !cleanSite,
      });
      results.push(doc);
    }
    return results.sort((a, b) => new Date(b.weekStartDate) - new Date(a.weekStartDate));
  })();

  if (!cleanSite) {
    activeAllSitesSyncPromise = runSync.finally(() => {
      activeAllSitesSyncPromise = null;
    });
    return activeAllSitesSyncPromise;
  }
  return runSync;
}

async function listWeeklyReports({ autoSync = true, site = '' } = {}) {
  const cleanSite = String(site || '').trim();
  if (autoSync || cleanSite) {
    return syncAllWeeklyReports({ site: cleanSite });
  }
  return WeeklyReport.find().sort({ weekStartDate: -1 }).lean();
}

async function getWeeklyReportByKey(weekKey, { site = '' } = {}) {
  const cleanSite = String(site || '').trim();
  const { weekKey: normalizedKey, weekStartDate } = resolveMondayWeekBounds(weekKey);
  if (cleanSite) {
    return computeAndSaveWeeklyReport(weekStartDate, { site: cleanSite, persist: false });
  }
  let doc = await WeeklyReport.findOne({ weekKey: normalizedKey }).lean();
  if (!doc) {
    doc = await computeAndSaveWeeklyReport(weekStartDate);
  }
  return doc;
}

module.exports = {
  resolveMondayWeekBounds,
  computeAndSaveWeeklyReport,
  syncAllWeeklyReports,
  listWeeklyReports,
  getWeeklyReportByKey,
};

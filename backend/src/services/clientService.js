const mongoose = require('mongoose');
const Client = require('../models/Client');
const Partner = require('../models/Partner');
const Record = require('../models/Record');
const Settlement = require('../models/Settlement');
const Bonus = require('../models/Bonus');
const ActivityLog = require('../models/ActivityLog');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('./activityLogService');
const { getOrCreateSettings } = require('./settingsService');
const { buildDateRangeFilter } = require('../utils/queryHelpers');
const {
  computeRecordPayTake,
  computeAmountPayTake,
  computeRemainingRatio,
  buildSettlementPayoutSummary,
  computeRecordPartnerTransfers,
  computeEqualPartnerSplitPercentages,
} = require('./calculationEngine');

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function summarizeClientSettledAndOverall({ records = [], settlements = [], convention, site = '' }) {
  const validRecords = [];
  for (const r of records) {
    if (!r || r.isDeleted) continue;
    if (site && r.site !== site) continue;
    validRecords.push(r);
  }

  // Track records that have explicit Settlement rows so Record.settledAmount is not double-counted
  const settlementRecordIds = new Set();
  let histSettledTotal = 0;
  let histSettledToUser = 0;
  let histSettledFromUser = 0;

  for (const s of settlements) {
    if (!s || s.newStatus === 'CANCELLED') continue;
    if (s.record && s.record.isDeleted) continue;
    if (site && s.record?.site !== site) continue;

    const recId = s.record?._id ? String(s.record._id) : s.record ? String(s.record) : '';
    if (recId) settlementRecordIds.add(recId);

    const amt =
      Number(s.paymentAmount || 0) > 0
        ? Number(s.paymentAmount)
        : Number(s.settledAmount || 0);
    if (amt <= 0) continue;

    histSettledTotal += amt;
    if (s.direction === 'PAY_TO_CLIENT') {
      histSettledToUser += amt;
    } else if (s.direction === 'TAKE_FROM_CLIENT') {
      histSettledFromUser += amt;
    }
  }

  const payTake = summarizeClientPayTake(validRecords, convention);

  // Include settledAmount from directly-settled records that have no Settlement history rows
  let recordOnlySettledTotal = 0;
  let recordOnlySettledToUser = 0;
  let recordOnlySettledFromUser = 0;

  for (const r of validRecords) {
    if (r.settlementStatus === 'CANCELLED') continue;
    const rid = r._id ? String(r._id) : '';
    if (rid && settlementRecordIds.has(rid)) continue;
    const settledAbs = Math.abs(Number(r.settledAmount || 0));
    if (settledAbs <= 0.0001) continue;
    recordOnlySettledTotal += settledAbs;
    const baseDir = computeAmountPayTake(r.ourShareAmount, convention, 'PENDING').direction;
    if (baseDir === 'PAY_TO_CLIENT') recordOnlySettledToUser += settledAbs;
    else if (baseDir === 'TAKE_FROM_CLIENT') recordOnlySettledFromUser += settledAbs;
  }

  const totalSettledAmount = Number((histSettledTotal + recordOnlySettledTotal).toFixed(2));
  const settledToUser = Number((histSettledToUser + recordOnlySettledToUser).toFixed(2));
  const settledFromUser = Number((histSettledFromUser + recordOnlySettledFromUser).toFixed(2));

  const totalPlusAmount = Number((settledToUser + Number(payTake.toPayClient || 0)).toFixed(2));
  const totalMinusAmount = Number((settledFromUser + Number(payTake.toTakeFromClient || 0)).toFixed(2));
  const overallNetAmount = Number((totalPlusAmount - totalMinusAmount).toFixed(2));
  const overallStatus =
    Math.abs(overallNetAmount) < 0.0001 ? 'EVEN' : overallNetAmount > 0 ? 'PLUS' : 'MINUS';

  return {
    ...payTake,
    totalSettledAmount,
    settledToUser,
    settledFromUser,
    totalPlusAmount,
    totalMinusAmount,
    overallNetAmount,
    overallAbsAmount: Number(Math.abs(overallNetAmount).toFixed(2)),
    overallStatus,
  };
}

function summarizeClientPayTake(records, convention) {
  let toPayClient = 0;
  let toTakeFromClient = 0;
  let signedRemaining = 0;
  let settledToUser = 0;
  let settledFromUser = 0;
  for (const r of records) {
    const pt = computeRecordPayTake(r, convention);
    signedRemaining += pt.signedRemaining || 0;
    if (pt.direction === 'PAY_TO_CLIENT') toPayClient += pt.amount;
    if (pt.direction === 'TAKE_FROM_CLIENT') toTakeFromClient += pt.amount;
    const settledAbs = r.settlementStatus === 'CANCELLED' ? 0 : Math.abs(Number(r.settledAmount || 0));
    if (settledAbs > 0.0001) {
      const basePt = computeAmountPayTake(r.ourShareAmount, convention, 'PENDING');
      if (basePt.direction === 'PAY_TO_CLIENT') settledToUser += settledAbs;
      else if (basePt.direction === 'TAKE_FROM_CLIENT') settledFromUser += settledAbs;
    }
  }
  const net = toPayClient - toTakeFromClient;
  return {
    toPayClient,
    toTakeFromClient,
    settledToUser: Number(settledToUser.toFixed(2)),
    settledFromUser: Number(settledFromUser.toFixed(2)),
    remainingShareAmount: Number(signedRemaining.toFixed(2)),
    netDirection: Math.abs(net) < 0.0001 ? 'SETTLED' : net > 0 ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT',
    netAmount: Math.abs(net),
  };
}

function summarizeClientPartnerPayTake(records, convention) {
  const map = new Map();
  for (const r of records) {
    if (r.settlementStatus === 'CANCELLED') continue;
    const isUnsettled = r.settlementStatus === 'PENDING' || r.settlementStatus === 'HOLD';
    const baseDir = computeAmountPayTake(r.ourShareAmount, convention, 'PENDING').direction;
    const splits =
      Array.isArray(r.partnerSplits) && r.partnerSplits.length > 0
        ? r.partnerSplits
        : r.partner
        ? [
            {
              partner: r.partner._id || r.partner,
              partnerNameSnapshot: r.partner.partnerName || r.partnerNameSnapshot || 'Partner',
              sharePercentage: r.partnerSharePercentage || 0,
              shareAmount: r.partnerShareAmount || 0,
            },
          ]
        : [];

    const ratio = computeRemainingRatio(r);
    for (const sp of splits) {
      const pid = String(sp.partner?._id || sp.partner || '');
      if (!pid) continue;
      if (!map.has(pid)) {
        map.set(pid, {
          partnerId: pid,
          partnerName: sp.partner?.partnerName || sp.partnerNameSnapshot || 'Partner',
          totalShareAmount: 0,
          remainingShareAmount: 0,
          settledAmount: 0,
          gotAmount: 0,
          paidAmount: 0,
          toPayClient: 0,
          toTakeFromClient: 0,
          recordCount: 0,
        });
      }
      const bucket = map.get(pid);
      const amt = Number(sp.shareAmount || 0);
      const remAmt = amt * ratio;
      const settledPortionAbs = Math.abs(amt) * (1 - ratio);
      bucket.totalShareAmount += amt;
      bucket.remainingShareAmount += remAmt;
      bucket.settledAmount += settledPortionAbs;
      if (baseDir === 'TAKE_FROM_CLIENT') {
        bucket.gotAmount += settledPortionAbs;
      } else if (baseDir === 'PAY_TO_CLIENT') {
        bucket.paidAmount += settledPortionAbs;
      }
      bucket.recordCount += 1;
      if (isUnsettled && ratio > 0) {
        const pt = computeAmountPayTake(remAmt, convention, r.settlementStatus);
        if (pt.direction === 'PAY_TO_CLIENT') bucket.toPayClient += pt.amount;
        if (pt.direction === 'TAKE_FROM_CLIENT') bucket.toTakeFromClient += pt.amount;
      }
    }
  }

  return Array.from(map.values()).map((b) => {
    const net = b.toPayClient - b.toTakeFromClient;
    return {
      ...b,
      remainingShareAmount: Number(b.remainingShareAmount.toFixed(2)),
      settledAmount: Number(b.settledAmount.toFixed(2)),
      gotAmount: Number(b.gotAmount.toFixed(2)),
      paidAmount: Number(b.paidAmount.toFixed(2)),
      netDirection: Math.abs(net) < 0.0001 ? 'SETTLED' : net > 0 ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT',
      netAmount: Math.abs(net),
    };
  });
}

async function resolveClientPartners({ partnerId, partnerSharePercentage, partners, allowPartialSplit = false }) {
  const normalizedInput = [];

  if (Array.isArray(partners) && partners.length > 0) {
    const validRows = partners.filter((p) => p.partnerId);
    const shouldAutoSplit =
      validRows.length > 0 &&
      validRows.every((p) => p.sharePercentage === undefined || p.sharePercentage === null);
    const equalPcts = shouldAutoSplit
      ? computeEqualPartnerSplitPercentages(validRows.length, 100)
      : [];

    validRows.forEach((p, idx) => {
      normalizedInput.push({
        partnerId: p.partnerId,
        sharePercentage: shouldAutoSplit ? equalPcts[idx] : Number(p.sharePercentage || 0),
      });
    });
  } else if (partnerId) {
    normalizedInput.push({
      partnerId,
      sharePercentage: Number(partnerSharePercentage ?? 100),
    });
  }

  if (normalizedInput.length === 0) {
    return { partner: null, partnerSharePercentage: 0, partners: [] };
  }

  const seen = new Set();
  const resolved = [];
  let totalPct = 0;

  for (const item of normalizedInput) {
    if (!mongoose.isValidObjectId(item.partnerId)) {
      throw new AppError('Invalid partner selected.', 400);
    }
    if (seen.has(String(item.partnerId))) {
      throw new AppError('Duplicate partner attached to the same client.', 400);
    }
    seen.add(String(item.partnerId));
    const doc = await Partner.findOne({ _id: item.partnerId, isDeleted: false });
    if (!doc) {
      throw new AppError('Selected partner was not found.', 404);
    }
    totalPct += item.sharePercentage;
    resolved.push({
      partner: doc._id,
      partnerName: doc.partnerName,
      sharePercentage: item.sharePercentage,
    });
  }

  if (resolved.length > 0) {
    if (allowPartialSplit) {
      if (totalPct > 100.01) {
        throw new AppError(
          `Combined partner share percentages cannot exceed 100% (currently ${Number(totalPct.toFixed(2))}%).`,
          400
        );
      }
    } else if (Math.abs(totalPct - 100) >= 0.01) {
      throw new AppError(
        `Combined partner share percentages must equal 100% (currently ${Number(totalPct.toFixed(2))}%).`,
        400
      );
    }
  }

  return {
    partner: resolved[0].partner,
    partnerSharePercentage: resolved[0].sharePercentage,
    partners: resolved.map(({ partner, sharePercentage }) => ({ partner, sharePercentage })),
    partnerSnapshots: resolved.map(({ partner, partnerName, sharePercentage }) => ({
      partnerId: partner,
      partnerName,
      sharePercentage,
    })),
  };
}

async function resolvePartnerSnapshotsFromDoc(clientDoc) {
  const raw =
    Array.isArray(clientDoc?.partners) && clientDoc.partners.length > 0
      ? clientDoc.partners.map((p) => ({
          partnerId: p.partner?._id || p.partner,
          sharePercentage: Number(p.sharePercentage || 0),
        }))
      : clientDoc?.partner
      ? [
          {
            partnerId: clientDoc.partner?._id || clientDoc.partner,
            sharePercentage: Number(clientDoc.partnerSharePercentage || 0),
          },
        ]
      : [];

  const ids = raw.map((r) => r.partnerId).filter(Boolean);
  if (ids.length === 0) return [];
  const docs = await Partner.find({ _id: { $in: ids } }).select('partnerName').lean();
  const nameMap = new Map(docs.map((d) => [String(d._id), d.partnerName]));
  return raw.map((r) => ({
    partnerId: r.partnerId,
    partnerName: nameMap.get(String(r.partnerId)) || 'Partner',
    sharePercentage: r.sharePercentage,
  }));
}

function formatPartnerSnapshotText(list) {
  if (!Array.isArray(list) || list.length === 0) return 'None';
  return list.map((p) => `${p.partnerName || 'Partner'} (${p.sharePercentage}%)`).join(', ');
}

function arePartnerSnapshotsEqual(a = [], b = []) {
  if (a.length !== b.length) return false;
  const sortFn = (x, y) => String(x.partnerId || '').localeCompare(String(y.partnerId || ''));
  const sa = [...a].sort(sortFn);
  const sb = [...b].sort(sortFn);
  return sa.every(
    (item, idx) =>
      String(item.partnerId || '') === String(sb[idx].partnerId || '') &&
      Math.abs(Number(item.sharePercentage || 0) - Number(sb[idx].sharePercentage || 0)) < 0.01
  );
}

function normalizeClientPartnersOutput(clientDoc) {
  if (Array.isArray(clientDoc.partners) && clientDoc.partners.length > 0) {
    return clientDoc.partners.map((entry) => ({
      partnerId: entry.partner?._id ? String(entry.partner._id) : String(entry.partner || ''),
      partnerName: entry.partner?.partnerName || '',
      username: entry.partner?.username || '',
      sharePercentage: entry.sharePercentage ?? 0,
    }));
  }
  if (clientDoc.partner) {
    return [
      {
        partnerId: clientDoc.partner._id ? String(clientDoc.partner._id) : String(clientDoc.partner),
        partnerName: clientDoc.partner.partnerName || '',
        username: clientDoc.partner.username || '',
        sharePercentage: clientDoc.partnerSharePercentage ?? 0,
      },
    ];
  }
  return [];
}

function buildOptionalDateRange(field, startDate, endDate) {
  return buildDateRangeFilter(field, startDate, endDate);
}

async function listClients({
  search = '',
  status = 'non_archived',
  overallStatus = '',
  startDate = '',
  endDate = '',
  site = '',
  page = 1,
  limit = 50,
} = {}) {
  const query = { isDeleted: false };
  if (status === 'non_archived') {
    query.status = { $in: ['active', 'inactive'] };
  } else if (status && status !== 'all') {
    query.status = status;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [{ clientName: rx }, { username: rx }, { defaultSite: rx }];
  }

  const normalizedOverallFilter = ['PLUS', 'MINUS', 'EVEN'].includes(String(overallStatus || '').toUpperCase())
    ? String(overallStatus).toUpperCase()
    : '';
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const skip = (safePage - 1) * safeLimit;

  let clientQuery = Client.find(query)
    .populate('partner', 'partnerName username')
    .populate('partners.partner', 'partnerName username')
    .sort({ clientName: 1 });
  if (!normalizedOverallFilter) {
    clientQuery = clientQuery.skip(skip).limit(safeLimit);
  }

  const [settings, clients, rawTotal, statusAgg] = await Promise.all([
    getOrCreateSettings(),
    clientQuery.lean(),
    Client.countDocuments(query),
    Client.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const counts = { active: 0, inactive: 0, archived: 0 };
  for (const row of statusAgg) {
    if (row._id && Object.prototype.hasOwnProperty.call(counts, row._id)) {
      counts[row._id] = row.count;
    }
  }

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const clientIds = clients.map((c) => c._id);
  const recDateFilter = buildOptionalDateRange('startDate', startDate, endDate);
  const setDateFilter = buildOptionalDateRange('settlementDate', startDate, endDate);
  const recMatch = {
    isDeleted: false,
    client: { $in: clientIds },
    ...(recDateFilter || {}),
    ...(site ? { site } : {}),
  };

  const [stats, clientRecords, clientSettlements] = await Promise.all([
    Record.aggregate([
      { $match: recMatch },
      {
        $group: {
          _id: '$client',
          totalRecords: { $sum: 1 },
          totalCredit: { $sum: '$totalCredit' },
          totalAvailablePoints: { $sum: '$availablePoints' },
          totalFinalPoints: { $sum: '$finalPoints' },
          totalOurShareAmount: { $sum: '$ourShareAmount' },
          totalPartnerShareAmount: { $sum: '$partnerShareAmount' },
          totalSettledAmount: {
            $sum: { $cond: [{ $ne: ['$settlementStatus', 'CANCELLED'] }, '$settledAmount', 0] },
          },
          pendingAmount: {
            $sum: {
              $cond: [
                { $in: ['$settlementStatus', ['PENDING', 'HOLD']] },
                {
                  $max: [
                    0,
                    { $subtract: [{ $abs: '$ourShareAmount' }, { $abs: { $ifNull: ['$settledAmount', 0] } }] },
                  ],
                },
                0,
              ],
            },
          },
        },
      },
    ]),
    Record.find({
      ...recMatch,
      settlementStatus: { $ne: 'CANCELLED' },
    })
      .select('client site ourShareAmount settledAmount settlementStatus isDeleted')
      .lean(),
    Settlement.find({
      client: { $in: clientIds },
      newStatus: { $ne: 'CANCELLED' },
      ...(setDateFilter || {}),
    })
      .populate('record', 'site isDeleted')
      .select('client record direction settledAmount paymentAmount newStatus settlementDate')
      .lean(),
  ]);

  const statsMap = new Map(stats.map((s) => [String(s._id), s]));
  const recordsByClient = new Map();
  for (const r of clientRecords) {
    const key = String(r.client);
    if (!recordsByClient.has(key)) recordsByClient.set(key, []);
    recordsByClient.get(key).push(r);
  }
  const settlementsByClient = new Map();
  for (const s of clientSettlements) {
    if (!s.client) continue;
    const key = String(s.client);
    if (!settlementsByClient.has(key)) settlementsByClient.set(key, []);
    settlementsByClient.get(key).push(s);
  }

  let items = clients.map((c) => {
    const key = String(c._id);
    const overall = summarizeClientSettledAndOverall({
      records: recordsByClient.get(key) || [],
      settlements: settlementsByClient.get(key) || [],
      convention,
      site,
    });
    const st = statsMap.get(key) || {
      totalRecords: 0,
      totalCredit: 0,
      totalAvailablePoints: 0,
      totalFinalPoints: 0,
      totalOurShareAmount: 0,
      totalPartnerShareAmount: 0,
      totalSettledAmount: 0,
      pendingAmount: 0,
    };
    return {
      ...c,
      attachedPartners: normalizeClientPartnersOutput(c),
      stats: {
        ...st,
        ...overall,
      },
    };
  });

  if (normalizedOverallFilter) {
    items = items.filter((item) => item.stats?.overallStatus === normalizedOverallFilter);
  }

  const total = normalizedOverallFilter ? items.length : rawTotal;
  const pagedItems = normalizedOverallFilter ? items.slice(skip, skip + safeLimit) : items;

  return {
    items: pagedItems,
    counts,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function listAllActiveClientsForSelect({ includeInactive = false } = {}) {
  const statusFilter = includeInactive ? { $in: ['active', 'inactive'] } : 'active';
  const clients = await Client.find({ isDeleted: false, status: statusFilter })
    .populate('partner', 'partnerName username')
    .populate('partners.partner', 'partnerName username')
    .sort({ status: 1, clientName: 1 })
    .select(
      'clientName username status defaultType defaultAccountType defaultSite defaultSharePercentage defaultRemark partner partnerSharePercentage partners'
    )
    .lean();

  return clients.map((c) => ({
    ...c,
    attachedPartners: normalizeClientPartnersOutput(c),
  }));
}

async function getClientById(id, { startDate = '', endDate = '', site = '' } = {}) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid client ID.', 400);
  }
  const [settings, client] = await Promise.all([
    getOrCreateSettings(),
    Client.findOne({ _id: id, isDeleted: false })
      .populate('partner', 'partnerName username')
      .populate('partners.partner', 'partnerName username')
      .lean(),
  ]);
  if (!client) {
    throw new AppError('Client not found.', 404);
  }

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const recDateFilter = buildOptionalDateRange('startDate', startDate, endDate);
  const setDateFilter = buildOptionalDateRange('settlementDate', startDate, endDate);
  const bonusDateFilter = buildOptionalDateRange('bonusDate', startDate, endDate);

  const recordFilterObj = {
    isDeleted: false,
    client: new mongoose.Types.ObjectId(id),
    ...(recDateFilter || {}),
    ...(site ? { site } : {}),
  };
  const settlementFilterObj = {
    client: id,
    ...(setDateFilter || {}),
  };
  const bonusFilterObj = {
    isDeleted: false,
    client: id,
    ...(bonusDateFilter || {}),
    ...(site ? { site } : {}),
  };

  const [totalsAgg, records, settlements, activityLogs, bonuses] = await Promise.all([
    Record.aggregate([
      { $match: recordFilterObj },
      {
        $group: {
          _id: null,
          totalRecords: { $sum: 1 },
          totalCredit: { $sum: '$totalCredit' },
          totalAvailablePoints: { $sum: '$availablePoints' },
          totalDeposit: { $sum: '$deposit' },
          totalWithdraw: { $sum: '$withdraw' },
          totalCasinoReport: { $sum: '$casinoReport' },
          totalSportReport: { $sum: '$sportReport' },
          totalFinalPoints: { $sum: '$finalPoints' },
          totalOurShareAmount: { $sum: '$ourShareAmount' },
          totalPartnerShareAmount: { $sum: '$partnerShareAmount' },
          totalSettledAmount: {
            $sum: { $cond: [{ $ne: ['$settlementStatus', 'CANCELLED'] }, '$settledAmount', 0] },
          },
          pendingCount: {
            $sum: { $cond: [{ $in: ['$settlementStatus', ['PENDING', 'HOLD']] }, 1, 0] },
          },
          pendingShareAmount: {
            $sum: {
              $cond: [
                { $in: ['$settlementStatus', ['PENDING', 'HOLD']] },
                {
                  $max: [
                    0,
                    { $subtract: [{ $abs: '$ourShareAmount' }, { $abs: { $ifNull: ['$settledAmount', 0] } }] },
                  ],
                },
                0,
              ],
            },
          },
        },
      },
    ]),
    Record.find({
      isDeleted: false,
      client: id,
      ...(recDateFilter || {}),
      ...(site ? { site } : {}),
    })
      .populate('partner', 'partnerName')
      .sort({ startDate: -1 })
      .limit(100)
      .lean(),
    Settlement.find(settlementFilterObj)
      .populate(
        'record',
        'startDate site isDeleted ourShareAmount partnerSplits partner partnerNameSnapshot partnerSharePercentage partnerShareAmount'
      )
      .sort({ settlementDate: -1, createdAt: -1 })
      .limit(100)
      .lean(),
    ActivityLog.find({ entityType: 'Client', entityId: String(id) })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    Bonus.find(bonusFilterObj)
      .sort({ bonusDate: -1, createdAt: -1 })
      .limit(100)
      .lean(),
  ]);

  const filteredSettlements = settlements.filter((s) => {
    if (s.record && s.record.isDeleted) return false;
    if (site && s.record?.site !== site) return false;
    return true;
  });

  const overallSummary = summarizeClientSettledAndOverall({
    records,
    settlements: filteredSettlements,
    convention,
    site,
  });
  const partnerBreakdown = summarizeClientPartnerPayTake(records, convention);
  const enrichedRecords = records.map((r) => {
    const pt = computeRecordPayTake(r, convention);
    const ratio = computeRemainingRatio(r);
    const payoutSummary = buildSettlementPayoutSummary({
      expectedShareAmount: r.ourShareAmount,
      settlementAmount: r.settledAmount,
      partnerSplits: r.partnerSplits,
      partner: r.partner,
      partnerNameSnapshot: r.partnerNameSnapshot,
      partnerSharePercentage: r.partnerSharePercentage,
      partnerShareAmount: r.partnerShareAmount,
      payTakeConvention: convention,
      settlementStatus: r.settlementStatus,
    });
    return {
      ...r,
      payTake: pt,
      payoutSummary,
      remainingFinalPoints: Number((Number(r.finalPoints || 0) * ratio).toFixed(2)),
      remainingShareAmount: pt.signedRemaining ?? 0,
    };
  });
  const remainingFinalPointsTotal = Number(
    enrichedRecords.reduce((sum, r) => sum + Number(r.remainingFinalPoints || 0), 0).toFixed(2)
  );
  const settlementHistory = filteredSettlements.map((h) => {
    const txAmount =
      h.newStatus === 'CANCELLED'
        ? 0
        : Number(h.paymentAmount || 0) > 0
        ? Number(h.paymentAmount)
        : Number(h.settledAmount || 0);
    const derived = buildSettlementPayoutSummary({
      expectedShareAmount: h.expectedShareAmount ?? h.record?.ourShareAmount ?? 0,
      settlementAmount: txAmount,
      partnerSplits: h.record?.partnerSplits,
      partner: h.record?.partner,
      partnerNameSnapshot: h.record?.partnerNameSnapshot,
      partnerSharePercentage: h.record?.partnerSharePercentage,
      partnerShareAmount: h.record?.partnerShareAmount,
      handledByPartner: h.handledByPartner,
      handledByPartnerName: h.handledByPartnerName,
      payTakeConvention: convention,
      settlementStatus: h.newStatus,
    });
    const hasStoredPayouts = Array.isArray(h.partnerPayouts) && h.partnerPayouts.length > 0;
    const payoutSummary = hasStoredPayouts
      ? (() => {
          const dir = h.direction || derived.direction;
          const mappedPayouts = h.partnerPayouts.map((pp) => ({
            partnerId: pp.partner ? String(pp.partner) : null,
            partnerName: pp.partnerName || 'Partner',
            sharePercentage: pp.sharePercentage || 0,
            amount: pp.amount || 0,
            role: pp.role || 'PARTNER_GETS',
          }));
          return {
            direction: dir,
            settledAmount: txAmount,
            userGetsAmount: h.userGetsAmount ?? derived.userGetsAmount,
            partnersTotalGetsAmount: h.partnersTotalGetsAmount ?? derived.partnersTotalGetsAmount,
            partnersTotalPaysAmount: derived.partnersTotalPaysAmount,
            companyGetsAmount: derived.companyGetsAmount,
            companyPaysAmount: derived.companyPaysAmount,
            partnerPayouts: mappedPayouts,
            interPartnerTransfers: computeRecordPartnerTransfers({
              partnerSplits: mappedPayouts,
              handledByPartner: h.handledByPartner,
              handledByPartnerName: h.handledByPartnerName,
              direction: dir,
            }),
          };
        })()
      : derived;
    return {
      ...h,
      transactionAmount: txAmount,
      payoutSummary,
    };
  });

  // Merge historical settlements into partnerBreakdown so running 1-row-per-user settlements stay reflected
  const histPartnerMap = new Map();

  for (const h of settlementHistory) {
    if (h.newStatus === 'CANCELLED') continue;
    const amt = Number(h.transactionAmount || 0);
    if (amt <= 0) continue;
    for (const pp of h.payoutSummary?.partnerPayouts || []) {
      const pid = pp.partnerId ? String(pp.partnerId) : '';
      if (!pid) continue;
      if (!histPartnerMap.has(pid)) {
        histPartnerMap.set(pid, {
          partnerId: pid,
          partnerName: pp.partnerName || 'Partner',
          gotAmount: 0,
          paidAmount: 0,
        });
      }
      const b = histPartnerMap.get(pid);
      if (pp.role === 'PARTNER_PAYS') {
        b.paidAmount += Number(pp.amount || 0);
      } else {
        b.gotAmount += Number(pp.amount || 0);
      }
    }
  }

  const mergedPartnerMap = new Map(partnerBreakdown.map((pb) => [String(pb.partnerId), { ...pb }]));
  for (const [pid, hb] of histPartnerMap.entries()) {
    if (!mergedPartnerMap.has(pid)) {
      mergedPartnerMap.set(pid, {
        partnerId: pid,
        partnerName: hb.partnerName,
        totalShareAmount: 0,
        remainingShareAmount: 0,
        settledAmount: 0,
        gotAmount: 0,
        paidAmount: 0,
        toPayClient: 0,
        toTakeFromClient: 0,
        recordCount: 0,
        netDirection: 'SETTLED',
        netAmount: 0,
      });
    }
    const pb = mergedPartnerMap.get(pid);
    pb.gotAmount = Number(Math.max(pb.gotAmount || 0, hb.gotAmount).toFixed(2));
    pb.paidAmount = Number(Math.max(pb.paidAmount || 0, hb.paidAmount).toFixed(2));
    pb.settledAmount = Number((pb.gotAmount + pb.paidAmount).toFixed(2));
  }

  const baseTotals = totalsAgg[0] || {
    totalRecords: 0,
    totalCredit: 0,
    totalAvailablePoints: 0,
    totalDeposit: 0,
    totalWithdraw: 0,
    totalCasinoReport: 0,
    totalSportReport: 0,
    totalFinalPoints: 0,
    totalOurShareAmount: 0,
    totalPartnerShareAmount: 0,
    totalSettledAmount: 0,
    pendingCount: 0,
    pendingShareAmount: 0,
  };

  const structuredHistory = Array.isArray(client.partnerHistory)
    ? [...client.partnerHistory]
        .filter((h) => h.action === 'PARTNERS_UPDATED' || (h.action === 'CREATED' && Array.isArray(h.newPartners) && h.newPartners.length > 0))
        .sort((a, b) => new Date(b.changedAt) - new Date(a.changedAt))
    : [];

  // Include older ActivityLog entries if they predate partnerHistory and actually changed partners
  const extraLegacyLogs = [];
  if (activityLogs.length > 0) {
    const partnerIdsForLogs = new Set();
    for (const log of activityLogs) {
      for (const entry of [...(log.previousValues?.partners || []), ...(log.newValues?.partners || [])]) {
        if (entry?.partner && mongoose.isValidObjectId(String(entry.partner))) {
          partnerIdsForLogs.add(String(entry.partner));
        }
      }
      if (log.previousValues?.partner && mongoose.isValidObjectId(String(log.previousValues.partner))) {
        partnerIdsForLogs.add(String(log.previousValues.partner));
      }
      if (log.newValues?.partner && mongoose.isValidObjectId(String(log.newValues.partner))) {
        partnerIdsForLogs.add(String(log.newValues.partner));
      }
    }
    const logPartnerDocs = partnerIdsForLogs.size
      ? await Partner.find({ _id: { $in: Array.from(partnerIdsForLogs) } }).select('partnerName').lean()
      : [];
    const logPartnerNameMap = new Map(logPartnerDocs.map((d) => [String(d._id), d.partnerName]));

    const mapRawPartnersFromLog = (vals) => {
      if (!vals) return [];
      if (Array.isArray(vals.partners) && vals.partners.length > 0) {
        return vals.partners.map((p) => ({
          partnerId: p.partner,
          partnerName: logPartnerNameMap.get(String(p.partner)) || 'Partner',
          sharePercentage: Number(p.sharePercentage || 0),
        }));
      }
      if (vals.partner) {
        return [
          {
            partnerId: vals.partner,
            partnerName: logPartnerNameMap.get(String(vals.partner)) || 'Partner',
            sharePercentage: Number(vals.partnerSharePercentage || 0),
          },
        ];
      }
      return [];
    };

    for (const log of activityLogs) {
      const logTime = new Date(log.createdAt).getTime();
      const alreadyTracked = structuredHistory.some(
        (h) => Math.abs(new Date(h.changedAt).getTime() - logTime) < 5000
      );
      if (alreadyTracked) continue;
      if (log.action !== 'CLIENT_CREATED' && log.action !== 'CLIENT_UPDATED') continue;
      const prevP = mapRawPartnersFromLog(log.previousValues);
      const newP = mapRawPartnersFromLog(log.newValues);
      if (log.action === 'CLIENT_CREATED' && newP.length === 0) continue;
      if (log.action === 'CLIENT_UPDATED' && arePartnerSnapshotsEqual(prevP, newP)) continue;
      extraLegacyLogs.push({
        _id: `log-${log._id}`,
        changedAt: log.createdAt,
        action: log.action === 'CLIENT_CREATED' ? 'CREATED' : 'PARTNERS_UPDATED',
        summary:
          log.action === 'CLIENT_CREATED'
            ? `Initial partners: ${formatPartnerSnapshotText(newP)}`
            : `Partners updated: ${formatPartnerSnapshotText(prevP)} → ${formatPartnerSnapshotText(newP)}`,
        previousPartners: prevP,
        newPartners: newP,
      });
    }
  }

  const clientHistory = [...structuredHistory, ...extraLegacyLogs].sort(
    (a, b) => new Date(b.changedAt) - new Date(a.changedAt)
  );

  return {
    client: {
      ...client,
      attachedPartners: normalizeClientPartnersOutput(client),
    },
    totals: {
      ...baseTotals,
      ...overallSummary,
      remainingFinalPoints: remainingFinalPointsTotal,
    },
    partnerBreakdown: Array.from(mergedPartnerMap.values()),
    records: enrichedRecords,
    settlementHistory,
    clientHistory,
    bonuses,
  };
}

async function createClient(payload) {
  const { partnerId, partnerSharePercentage, partners, ...rest } = payload;
  const allowPartialSplit = String(rest.defaultAccountType || '').trim().toLowerCase() === 'master';
  const resolved = await resolveClientPartners({ partnerId, partnerSharePercentage, partners, allowPartialSplit });
  const now = new Date();
  const initialPartnerSnaps = resolved.partnerSnapshots || [];

  const client = await Client.create({
    ...rest,
    partner: resolved.partner,
    partnerSharePercentage: resolved.partnerSharePercentage,
    partners: resolved.partners,
    partnerHistory:
      initialPartnerSnaps.length > 0
        ? [
            {
              changedAt: now,
              action: 'CREATED',
              summary: `Initial partners: ${formatPartnerSnapshotText(initialPartnerSnaps)}`,
              previousPartners: [],
              newPartners: initialPartnerSnaps,
            },
          ]
        : [],
  });

  await logActivity({
    action: 'CLIENT_CREATED',
    entityType: 'Client',
    entityId: client._id,
    summary: `Created client "${client.clientName}" (${client.username})`,
    newValues: client.toObject(),
  });

  return client;
}

async function updateClient(id, payload) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid client ID.', 400);
  }
  const client = await Client.findOne({ _id: id, isDeleted: false });
  if (!client) {
    throw new AppError('Client not found.', 404);
  }

  const previousValues = client.toObject();
  const prevPartnerSnaps = await resolvePartnerSnapshotsFromDoc(previousValues);
  const { partnerId, partnerSharePercentage, partners, ...rest } = payload;
  const nextAccountType = rest.defaultAccountType !== undefined ? rest.defaultAccountType : previousValues.defaultAccountType;
  const allowPartialSplit = String(nextAccountType || '').trim().toLowerCase() === 'master';
  const resolved = await resolveClientPartners({ partnerId, partnerSharePercentage, partners, allowPartialSplit });
  const newPartnerSnaps = resolved.partnerSnapshots || [];

  const partnersChanged = !arePartnerSnapshotsEqual(prevPartnerSnaps, newPartnerSnaps);

  Object.assign(client, rest, {
    partner: resolved.partner,
    partnerSharePercentage: resolved.partnerSharePercentage,
    partners: resolved.partners,
  });

  if (partnersChanged) {
    client.partnerHistory = Array.isArray(client.partnerHistory) ? client.partnerHistory : [];
    client.partnerHistory.push({
      changedAt: new Date(),
      action: 'PARTNERS_UPDATED',
      summary: `Partners updated: ${formatPartnerSnapshotText(prevPartnerSnaps)} → ${formatPartnerSnapshotText(newPartnerSnaps)}`,
      previousPartners: prevPartnerSnaps,
      newPartners: newPartnerSnaps,
    });
  }

  await client.save();

  await logActivity({
    action: 'CLIENT_UPDATED',
    entityType: 'Client',
    entityId: client._id,
    summary: `Updated client "${client.clientName}" (${client.username})`,
    previousValues,
    newValues: client.toObject(),
  });

  return client;
}

async function updateClientStatus(id, status) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid client ID.', 400);
  }
  const client = await Client.findOne({ _id: id, isDeleted: false });
  if (!client) {
    throw new AppError('Client not found.', 404);
  }

  const prevStatus = client.status;
  if (prevStatus === status) return client;

  client.status = status;
  await client.save();

  await logActivity({
    action: 'CLIENT_UPDATED',
    entityType: 'Client',
    entityId: client._id,
    summary: `Marked client "${client.clientName}" (${client.username}) as ${status}`,
    previousValues: { status: prevStatus },
    newValues: { status },
  });

  return client;
}

async function deleteOrArchiveClient(id, { mode = 'archive' } = {}) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid client ID.', 400);
  }
  const client = await Client.findOne({ _id: id, isDeleted: false });
  if (!client) {
    throw new AppError('Client not found.', 404);
  }

  if (mode === 'delete') {
    const linkedRecords = await Record.countDocuments({ isDeleted: false, client: client._id });
    if (linkedRecords > 0) {
      throw new AppError(
        `Client has ${linkedRecords} active record(s). Archive the client instead to preserve historical records.`,
        409
      );
    }
    const prev = client.toObject();
    client.isDeleted = true;
    client.deletedAt = new Date();
    await client.save();

    await logActivity({
      action: 'CLIENT_DELETED',
      entityType: 'Client',
      entityId: client._id,
      summary: `Deleted client "${client.clientName}" (${client.username})`,
      previousValues: prev,
    });
    return { action: 'deleted', client };
  }

  const nextStatus = client.status === 'archived' ? 'active' : 'archived';
  const prevStatus = client.status;
  client.status = nextStatus;
  await client.save();

  await logActivity({
    action: nextStatus === 'archived' ? 'CLIENT_ARCHIVED' : 'CLIENT_RESTORED',
    entityType: 'Client',
    entityId: client._id,
    summary: `${nextStatus === 'archived' ? 'Archived' : 'Restored'} client "${client.clientName}"`,
    previousValues: { status: prevStatus },
    newValues: { status: nextStatus },
  });

  return { action: nextStatus, client };
}

module.exports = {
  listClients,
  listAllActiveClientsForSelect,
  getClientById,
  createClient,
  updateClient,
  updateClientStatus,
  deleteOrArchiveClient,
};

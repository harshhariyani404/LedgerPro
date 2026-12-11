const mongoose = require('mongoose');
const Client = require('../models/Client');
const Partner = require('../models/Partner');
const Record = require('../models/Record');
const Settlement = require('../models/Settlement');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('./activityLogService');
const { getOrCreateSettings } = require('./settingsService');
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

async function resolveClientPartners({ partnerId, partnerSharePercentage, partners }) {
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
      sharePercentage: item.sharePercentage,
    });
  }

  if (resolved.length > 0 && Math.abs(totalPct - 100) >= 0.01) {
    throw new AppError(
      `Combined partner share percentages must equal 100% (currently ${Number(totalPct.toFixed(2))}%).`,
      400
    );
  }

  return {
    partner: resolved[0].partner,
    partnerSharePercentage: resolved[0].sharePercentage,
    partners: resolved,
  };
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

async function listClients({ search = '', status = 'active', page = 1, limit = 50 } = {}) {
  const query = { isDeleted: false };
  if (status && status !== 'all') {
    query.status = status;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [{ clientName: rx }, { username: rx }, { defaultSite: rx }];
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const skip = (safePage - 1) * safeLimit;

  const [settings, clients, total] = await Promise.all([
    getOrCreateSettings(),
    Client.find(query)
      .populate('partner', 'partnerName username')
      .populate('partners.partner', 'partnerName username')
      .sort({ clientName: 1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Client.countDocuments(query),
  ]);

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const clientIds = clients.map((c) => c._id);

  const [stats, unsettledRecords] = await Promise.all([
    Record.aggregate([
      { $match: { isDeleted: false, client: { $in: clientIds } } },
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
      isDeleted: false,
      client: { $in: clientIds },
      settlementStatus: { $in: ['PENDING', 'HOLD'] },
    })
      .select('client ourShareAmount settledAmount settlementStatus')
      .lean(),
  ]);

  const statsMap = new Map(stats.map((s) => [String(s._id), s]));
  const recordsByClient = new Map();
  for (const r of unsettledRecords) {
    const key = String(r.client);
    if (!recordsByClient.has(key)) recordsByClient.set(key, []);
    recordsByClient.get(key).push(r);
  }

  const items = clients.map((c) => {
    const pt = summarizeClientPayTake(recordsByClient.get(String(c._id)) || [], convention);
    const st = statsMap.get(String(c._id)) || {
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
        ...pt,
      },
    };
  });

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function listAllActiveClientsForSelect() {
  const clients = await Client.find({ isDeleted: false, status: 'active' })
    .populate('partner', 'partnerName username')
    .populate('partners.partner', 'partnerName username')
    .sort({ clientName: 1 })
    .select(
      'clientName username defaultType defaultAccountType defaultSite defaultSharePercentage defaultRemark partner partnerSharePercentage partners'
    )
    .lean();

  return clients.map((c) => ({
    ...c,
    attachedPartners: normalizeClientPartnersOutput(c),
  }));
}

async function getClientById(id) {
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

  const [totalsAgg, records, settlements] = await Promise.all([
    Record.aggregate([
      { $match: { isDeleted: false, client: new mongoose.Types.ObjectId(id) } },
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
    Record.find({ isDeleted: false, client: id })
      .populate('partner', 'partnerName')
      .sort({ startDate: -1 })
      .limit(100)
      .lean(),
    Settlement.find({ client: id })
      .populate(
        'record',
        'startDate site ourShareAmount partnerSplits partner partnerNameSnapshot partnerSharePercentage partnerShareAmount'
      )
      .sort({ settlementDate: -1, createdAt: -1 })
      .limit(100)
      .lean(),
  ]);

  const payTake = summarizeClientPayTake(records, convention);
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
  const settlementHistory = settlements.map((h) => {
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

  // Merge historical settlements into totals and partnerBreakdown so running 1-row-per-user settlements stay reflected
  let histSettledTotal = 0;
  let histSettledToUser = 0;
  let histSettledFromUser = 0;
  const histPartnerMap = new Map();

  for (const h of settlementHistory) {
    if (h.newStatus === 'CANCELLED') continue;
    const amt = Number(h.transactionAmount || 0);
    if (amt <= 0) continue;
    histSettledTotal += amt;
    if (h.payoutSummary?.direction === 'PAY_TO_CLIENT') {
      histSettledToUser += amt;
    } else if (h.payoutSummary?.direction === 'TAKE_FROM_CLIENT') {
      histSettledFromUser += amt;
    }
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

  return {
    client: {
      ...client,
      attachedPartners: normalizeClientPartnersOutput(client),
    },
    totals: {
      ...baseTotals,
      ...payTake,
      totalSettledAmount: Number(Math.max(baseTotals.totalSettledAmount || 0, histSettledTotal).toFixed(2)),
      settledToUser: Number(Math.max(payTake.settledToUser || 0, histSettledToUser).toFixed(2)),
      settledFromUser: Number(Math.max(payTake.settledFromUser || 0, histSettledFromUser).toFixed(2)),
      remainingFinalPoints: remainingFinalPointsTotal,
    },
    partnerBreakdown: Array.from(mergedPartnerMap.values()),
    records: enrichedRecords,
    settlementHistory,
  };
}

async function createClient(payload) {
  const { partnerId, partnerSharePercentage, partners, ...rest } = payload;
  const resolved = await resolveClientPartners({ partnerId, partnerSharePercentage, partners });

  const client = await Client.create({
    ...rest,
    partner: resolved.partner,
    partnerSharePercentage: resolved.partnerSharePercentage,
    partners: resolved.partners,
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
  const client = await Client.findOne({ _id: id, isDeleted: false });
  if (!client) {
    throw new AppError('Client not found.', 404);
  }

  const previousValues = client.toObject();
  const { partnerId, partnerSharePercentage, partners, ...rest } = payload;
  const resolved = await resolveClientPartners({ partnerId, partnerSharePercentage, partners });

  Object.assign(client, rest, {
    partner: resolved.partner,
    partnerSharePercentage: resolved.partnerSharePercentage,
    partners: resolved.partners,
  });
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

async function deleteOrArchiveClient(id, { mode = 'archive' } = {}) {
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
  deleteOrArchiveClient,
};

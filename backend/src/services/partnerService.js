const mongoose = require('mongoose');
const Partner = require('../models/Partner');
const Client = require('../models/Client');
const Record = require('../models/Record');
const PartnerTransfer = require('../models/PartnerTransfer');
const Settlement = require('../models/Settlement');
const Bonus = require('../models/Bonus');
const MasterData = require('../models/MasterData');
const { ensurePartnersForActiveSites } = require('./masterDataService');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('./activityLogService');
const { getOrCreateSettings } = require('./settingsService');
const {
  computeAmountPayTake,
  computeRemainingRatio,
  computeInterPartnerTransfers,
} = require('./calculationEngine');

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getPartnerSplitFromRecord(record, partnerIdStr) {
  if (Array.isArray(record.partnerSplits) && record.partnerSplits.length > 0) {
    const match = record.partnerSplits.find((sp) => String(sp.partner) === partnerIdStr);
    if (match) {
      return {
        sharePercentage: Number(match.sharePercentage || 0),
        shareAmount: Number(match.shareAmount || 0),
      };
    }
    return null;
  }
  if (String(record.partner || '') === partnerIdStr) {
    return {
      sharePercentage: Number(record.partnerSharePercentage || 0),
      shareAmount: Number(record.partnerShareAmount || 0),
    };
  }
  return null;
}

function buildOptionalDateRange(field, startDate, endDate) {
  if (!startDate && !endDate) return null;
  const range = {};
  if (startDate) {
    const s = new Date(startDate);
    if (!Number.isNaN(s.getTime())) {
      s.setHours(0, 0, 0, 0);
      range.$gte = s;
    }
  }
  if (endDate) {
    const e = new Date(endDate);
    if (!Number.isNaN(e.getTime())) {
      e.setHours(23, 59, 59, 999);
      range.$lte = e;
    }
  }
  return Object.keys(range).length > 0 ? { [field]: range } : null;
}

async function listPartners({
  search = '',
  status = 'active',
  startDate = '',
  endDate = '',
  site = '',
  page = 1,
  limit = 50,
} = {}) {
  const query = { isDeleted: false };
  if (status && status !== 'all') {
    query.status = status;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [{ partnerName: rx }, { username: rx }, { phone: rx }];
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const skip = (safePage - 1) * safeLimit;

  const [settings, partners, total] = await Promise.all([
    getOrCreateSettings(),
    Partner.find(query).sort({ partnerName: 1 }).skip(skip).limit(safeLimit).lean(),
    Partner.countDocuments(query),
  ]);

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const partnerIds = partners.map((p) => p._id);
  const recDateFilter = buildOptionalDateRange('startDate', startDate, endDate);
  const trDateFilter = buildOptionalDateRange('transferDate', startDate, endDate);
  const setDateFilter = buildOptionalDateRange('settlementDate', startDate, endDate);

  const [clients, records, transfers, settlements] = await Promise.all([
    Client.find({
      isDeleted: false,
      $or: [{ partner: { $in: partnerIds } }, { 'partners.partner': { $in: partnerIds } }],
    })
      .select('partner partners')
      .lean(),
    Record.find({
      isDeleted: false,
      $or: [{ partner: { $in: partnerIds } }, { 'partnerSplits.partner': { $in: partnerIds } }],
      ...(recDateFilter || {}),
      ...(site ? { site } : {}),
    })
      .select(
        'partner partnerSharePercentage partnerShareAmount partnerSplits handledByPartner ourShareAmount settledAmount settlementStatus'
      )
      .lean(),
    PartnerTransfer.find({
      isDeleted: false,
      $or: [{ fromPartner: { $in: partnerIds } }, { toPartner: { $in: partnerIds } }],
      ...(trDateFilter || {}),
    }).lean(),
    Settlement.find({
      newStatus: { $ne: 'CANCELLED' },
      'partnerPayouts.partner': { $in: partnerIds },
      ...(setDateFilter || {}),
    })
      .select('handledByPartner handledByPartnerName direction partnerPayouts paymentAmount newStatus')
      .lean(),
  ]);

  const clientCountMap = new Map();
  for (const c of clients) {
    const attachedIds = new Set();
    if (c.partner) attachedIds.add(String(c.partner));
    if (Array.isArray(c.partners)) {
      for (const cp of c.partners) {
        if (cp.partner) attachedIds.add(String(cp.partner));
      }
    }
    for (const pid of attachedIds) {
      clientCountMap.set(pid, (clientCountMap.get(pid) || 0) + 1);
    }
  }

  const statsMap = new Map();
  const ensureBucket = (pid) => {
    if (!statsMap.has(pid)) {
      statsMap.set(pid, {
        totalRecords: 0,
        totalPartnerShareAmount: 0,
        settledPartnerAmount: 0,
        gotFromClientsAmount: 0,
        paidToClientsAmount: 0,
        pendingPartnerAmount: 0,
        toPayClient: 0,
        toTakeFromClient: 0,
      });
    }
    return statsMap.get(pid);
  };

  for (const r of records) {
    if (r.settlementStatus === 'CANCELLED') continue;
    const ratio = computeRemainingRatio(r);
    const isUnsettled = (r.settlementStatus === 'PENDING' || r.settlementStatus === 'HOLD') && ratio > 0;
    const baseDir = computeAmountPayTake(r.ourShareAmount, convention, 'PENDING').direction;

    if (Array.isArray(r.partnerSplits) && r.partnerSplits.length > 0) {
      for (const sp of r.partnerSplits) {
        const pid = String(sp.partner || '');
        if (!pid) continue;
        const b = ensureBucket(pid);
        const amt = Number(sp.shareAmount || 0);
        const remainingAmt = amt * ratio;
        const settledPortion = Math.abs(amt) * (1 - ratio);
        b.totalRecords += 1;
        b.totalPartnerShareAmount += amt;
        b.settledPartnerAmount += settledPortion;
        if (baseDir === 'TAKE_FROM_CLIENT') b.gotFromClientsAmount += settledPortion;
        if (baseDir === 'PAY_TO_CLIENT') b.paidToClientsAmount += settledPortion;
        if (isUnsettled) {
          b.pendingPartnerAmount += remainingAmt;
          const pt = computeAmountPayTake(remainingAmt, convention, r.settlementStatus);
          if (pt.direction === 'PAY_TO_CLIENT') b.toPayClient += pt.amount;
          if (pt.direction === 'TAKE_FROM_CLIENT') b.toTakeFromClient += pt.amount;
        }
      }
    } else if (r.partner) {
      const pid = String(r.partner);
      const b = ensureBucket(pid);
      const amt = Number(r.partnerShareAmount || 0);
      const remainingAmt = amt * ratio;
      const settledPortion = Math.abs(amt) * (1 - ratio);
      b.totalRecords += 1;
      b.totalPartnerShareAmount += amt;
      b.settledPartnerAmount += settledPortion;
      if (baseDir === 'TAKE_FROM_CLIENT') b.gotFromClientsAmount += settledPortion;
      if (baseDir === 'PAY_TO_CLIENT') b.paidToClientsAmount += settledPortion;
      if (isUnsettled) {
        b.pendingPartnerAmount += remainingAmt;
        const pt = computeAmountPayTake(remainingAmt, convention, r.settlementStatus);
        if (pt.direction === 'PAY_TO_CLIENT') b.toPayClient += pt.amount;
        if (pt.direction === 'TAKE_FROM_CLIENT') b.toTakeFromClient += pt.amount;
      }
    }
  }

  const histPartnerMap = new Map();
  for (const s of settlements) {
    for (const pp of s.partnerPayouts || []) {
      const pid = String(pp.partner || '');
      if (!pid) continue;
      if (!histPartnerMap.has(pid)) histPartnerMap.set(pid, { got: 0, paid: 0 });
      const b = histPartnerMap.get(pid);
      if (pp.role === 'PARTNER_PAYS') b.paid += Number(pp.amount || 0);
      else b.got += Number(pp.amount || 0);
    }
  }

  const items = partners.map((p) => {
    const pid = String(p._id);
    const st = ensureBucket(pid);
    const hb = histPartnerMap.get(pid);
    if (hb) {
      st.gotFromClientsAmount = Number(Math.max(st.gotFromClientsAmount, hb.got).toFixed(2));
      st.paidToClientsAmount = Number(Math.max(st.paidToClientsAmount, hb.paid).toFixed(2));
      st.settledPartnerAmount = Number((st.gotFromClientsAmount + st.paidToClientsAmount).toFixed(2));
    }
    const net = st.toPayClient - st.toTakeFromClient;
    const interPartner = computeInterPartnerTransfers(records, pid, convention, transfers, settlements);
    const interPayTotal = interPartner.reduce((s, x) => s + x.toPayPartner, 0);
    const interReceiveTotal = interPartner.reduce((s, x) => s + x.toReceiveFromPartner, 0);
    const interNet = interPayTotal - interReceiveTotal;
    return {
      ...p,
      stats: {
        totalClients: clientCountMap.get(pid) || 0,
        ...st,
        netDirection: Math.abs(net) < 0.0001 ? 'SETTLED' : net > 0 ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT',
        netAmount: Math.abs(net),
        interPartnerToPay: interPayTotal,
        interPartnerToReceive: interReceiveTotal,
        interPartnerNetDirection:
          Math.abs(interNet) < 0.0001
            ? 'SETTLED'
            : interNet > 0
            ? 'PAY_TO_PARTNER'
            : 'RECEIVE_FROM_PARTNER',
        interPartnerNetAmount: Math.abs(interNet),
        interPartnerBalances: interPartner.filter((x) => x.netAmount > 0.0001),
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

async function listActivePartnersForSelect({ includeSites = false } = {}) {
  if (includeSites) {
    await ensurePartnersForActiveSites();
    return Partner.find({ isDeleted: false, status: 'active' })
      .sort({ partnerName: 1 })
      .select('partnerName username')
      .lean();
  }

  const [partners, sites] = await Promise.all([
    Partner.find({ isDeleted: false, status: 'active' })
      .sort({ partnerName: 1 })
      .select('partnerName username')
      .lean(),
    MasterData.find({ category: 'SITE' }).select('label code').lean(),
  ]);

  const siteKeys = new Set();
  for (const s of sites) {
    const labelKey = String(s.label || '').trim().toLowerCase();
    const codeKey = String(s.code || '').trim().toLowerCase();
    if (labelKey) {
      siteKeys.add(labelKey);
      siteKeys.add(labelKey.replace(/\s+/g, '_'));
    }
    if (codeKey) {
      siteKeys.add(codeKey);
    }
  }

  return partners.filter((p) => {
    const nameKey = String(p.partnerName || '').trim().toLowerCase();
    const userKey = String(p.username || '').trim().toLowerCase();
    return !siteKeys.has(nameKey) && !siteKeys.has(nameKey.replace(/\s+/g, '_')) && !siteKeys.has(userKey);
  });
}

async function getPartnerById(id, { startDate = '', endDate = '', site = '' } = {}) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid partner ID.', 400);
  }
  const [settings, partner] = await Promise.all([
    getOrCreateSettings(),
    Partner.findOne({ _id: id, isDeleted: false }).lean(),
  ]);
  if (!partner) {
    throw new AppError('Partner not found.', 404);
  }

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const partnerIdObj = new mongoose.Types.ObjectId(id);
  const pidStr = String(id);
  const recDateFilter = buildOptionalDateRange('startDate', startDate, endDate);
  const trDateFilter = buildOptionalDateRange('transferDate', startDate, endDate);
  const setDateFilter = buildOptionalDateRange('settlementDate', startDate, endDate);
  const bonusDateFilter = buildOptionalDateRange('bonusDate', startDate, endDate);

  const [clients, records, transfers, settlements, bonuses] = await Promise.all([
    Client.find({
      isDeleted: false,
      $or: [{ partner: partnerIdObj }, { 'partners.partner': partnerIdObj }],
    })
      .sort({ clientName: 1 })
      .lean(),
    Record.find({
      isDeleted: false,
      $or: [{ partner: partnerIdObj }, { 'partnerSplits.partner': partnerIdObj }],
      ...(recDateFilter || {}),
      ...(site ? { site } : {}),
    })
      .sort({ startDate: -1 })
      .limit(200)
      .lean(),
    PartnerTransfer.find({
      isDeleted: false,
      $or: [{ fromPartner: partnerIdObj }, { toPartner: partnerIdObj }],
      ...(trDateFilter || {}),
    })
      .sort({ transferDate: -1, createdAt: -1 })
      .lean(),
    Settlement.find({
      newStatus: { $ne: 'CANCELLED' },
      'partnerPayouts.partner': partnerIdObj,
      ...(setDateFilter || {}),
    })
      .select('client username handledByPartner handledByPartnerName direction partnerPayouts paymentAmount newStatus')
      .lean(),
    Bonus.find({
      isDeleted: false,
      partner: partnerIdObj,
      ...(bonusDateFilter || {}),
      ...(site ? { site } : {}),
    })
      .sort({ bonusDate: -1, createdAt: -1 })
      .limit(100)
      .lean(),
  ]);

  const clientBreakdownMap = new Map();
  for (const c of clients) {
    const cp = Array.isArray(c.partners)
      ? c.partners.find((x) => String(x.partner) === pidStr)
      : null;
    clientBreakdownMap.set(String(c._id), {
      clientId: String(c._id),
      clientName: c.clientName,
      username: c.username,
      configuredSharePercentage: cp ? cp.sharePercentage : c.partnerSharePercentage || 0,
      recordCount: 0,
      totalPartnerShare: 0,
      settledAmount: 0,
      gotAmount: 0,
      paidAmount: 0,
      toPayClient: 0,
      toTakeFromClient: 0,
    });
  }

  const totals = {
    totalRecords: 0,
    totalPartnerShareAmount: 0,
    settledPartnerAmount: 0,
    gotFromClientsAmount: 0,
    paidToClientsAmount: 0,
    pendingPartnerAmount: 0,
    toPayClient: 0,
    toTakeFromClient: 0,
  };

  const enrichedRecords = [];
  for (const r of records) {
    if (r.settlementStatus === 'CANCELLED') continue;
    const split = getPartnerSplitFromRecord(r, pidStr);
    if (!split) continue;

    const amt = split.shareAmount;
    const ratio = computeRemainingRatio(r);
    const remainingAmt = amt * ratio;
    const settledPortion = Math.abs(amt) * (1 - ratio);
    const baseDir = computeAmountPayTake(r.ourShareAmount, convention, 'PENDING').direction;
    const isUnsettled = (r.settlementStatus === 'PENDING' || r.settlementStatus === 'HOLD') && ratio > 0;
    const pt = computeAmountPayTake(remainingAmt, convention, isUnsettled ? r.settlementStatus : 'SETTLED');

    totals.totalRecords += 1;
    totals.totalPartnerShareAmount += amt;
    totals.settledPartnerAmount += settledPortion;
    if (baseDir === 'TAKE_FROM_CLIENT') totals.gotFromClientsAmount += settledPortion;
    if (baseDir === 'PAY_TO_CLIENT') totals.paidToClientsAmount += settledPortion;
    if (isUnsettled) {
      totals.pendingPartnerAmount += remainingAmt;
      if (pt.direction === 'PAY_TO_CLIENT') totals.toPayClient += pt.amount;
      if (pt.direction === 'TAKE_FROM_CLIENT') totals.toTakeFromClient += pt.amount;
    }

    const cKey = r.client ? String(r.client) : `unlinked:${r.username}`;
    if (!clientBreakdownMap.has(cKey)) {
      clientBreakdownMap.set(cKey, {
        clientId: r.client ? String(r.client) : null,
        clientName: r.clientNameSnapshot || r.username,
        username: r.username,
        configuredSharePercentage: split.sharePercentage,
        recordCount: 0,
        totalPartnerShare: 0,
        settledAmount: 0,
        gotAmount: 0,
        paidAmount: 0,
        toPayClient: 0,
        toTakeFromClient: 0,
      });
    }
    const cb = clientBreakdownMap.get(cKey);
    cb.recordCount += 1;
    cb.totalPartnerShare += amt;
    cb.settledAmount += settledPortion;
    if (baseDir === 'TAKE_FROM_CLIENT') cb.gotAmount += settledPortion;
    if (baseDir === 'PAY_TO_CLIENT') cb.paidAmount += settledPortion;
    if (isUnsettled) {
      if (pt.direction === 'PAY_TO_CLIENT') cb.toPayClient += pt.amount;
      if (pt.direction === 'TAKE_FROM_CLIENT') cb.toTakeFromClient += pt.amount;
    }

    enrichedRecords.push({
      ...r,
      thisPartnerSharePercentage: split.sharePercentage,
      thisPartnerShareAmount: amt,
      thisPartnerSettledAmount: Number(settledPortion.toFixed(2)),
      thisPartnerDirection: baseDir === 'SETTLED' ? null : baseDir,
      thisPartnerPayTake: pt,
    });
  }

  let histGotTotal = 0;
  let histPaidTotal = 0;
  for (const s of settlements) {
    const pp = (s.partnerPayouts || []).find((x) => String(x.partner || '') === pidStr);
    if (!pp) continue;
    const amt = Number(pp.amount || 0);
    if (pp.role === 'PARTNER_PAYS') histPaidTotal += amt;
    else histGotTotal += amt;
    const cKey = s.client ? String(s.client) : `unlinked:${s.username}`;
    const cb = clientBreakdownMap.get(cKey);
    if (cb) {
      if (pp.role === 'PARTNER_PAYS') cb.paidAmount = Number((cb.paidAmount + amt).toFixed(2));
      else cb.gotAmount = Number((cb.gotAmount + amt).toFixed(2));
      cb.settledAmount = Number((cb.gotAmount + cb.paidAmount).toFixed(2));
    }
  }
  totals.gotFromClientsAmount = Number(Math.max(totals.gotFromClientsAmount, histGotTotal).toFixed(2));
  totals.paidToClientsAmount = Number(Math.max(totals.paidToClientsAmount, histPaidTotal).toFixed(2));
  totals.settledPartnerAmount = Number(
    (totals.gotFromClientsAmount + totals.paidToClientsAmount).toFixed(2)
  );

  const clientBreakdown = Array.from(clientBreakdownMap.values()).map((cb) => {
    const net = cb.toPayClient - cb.toTakeFromClient;
    return {
      ...cb,
      netDirection: Math.abs(net) < 0.0001 ? 'SETTLED' : net > 0 ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT',
      netAmount: Math.abs(net),
    };
  });

  const netTotal = totals.toPayClient - totals.toTakeFromClient;
  const interPartnerBalances = computeInterPartnerTransfers(
    records,
    pidStr,
    convention,
    transfers,
    settlements
  );

  return {
    partner,
    clients,
    clientBreakdown,
    interPartnerBalances,
    transfers,
    records: enrichedRecords,
    bonuses,
    totals: {
      ...totals,
      netDirection:
        Math.abs(netTotal) < 0.0001 ? 'SETTLED' : netTotal > 0 ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT',
      netAmount: Math.abs(netTotal),
    },
  };
}

async function createPartnerTransfer(payload) {
  if (
    !mongoose.isValidObjectId(payload.fromPartnerId) ||
    !mongoose.isValidObjectId(payload.toPartnerId)
  ) {
    throw new AppError('Invalid partner ID supplied.', 400);
  }
  if (String(payload.fromPartnerId) === String(payload.toPartnerId)) {
    throw new AppError('Paying and receiving partners must be different.', 400);
  }
  const [fromDoc, toDoc] = await Promise.all([
    Partner.findOne({ _id: payload.fromPartnerId, isDeleted: false }).lean(),
    Partner.findOne({ _id: payload.toPartnerId, isDeleted: false }).lean(),
  ]);
  if (!fromDoc || !toDoc) {
    throw new AppError('Partner not found.', 404);
  }

  const transferDate = payload.transferDate ? new Date(payload.transferDate) : new Date();
  if (Number.isNaN(transferDate.getTime())) {
    throw new AppError('Invalid transfer date.', 400);
  }

  const transfer = await PartnerTransfer.create({
    fromPartner: fromDoc._id,
    fromPartnerName: fromDoc.partnerName,
    toPartner: toDoc._id,
    toPartnerName: toDoc.partnerName,
    amount: Number(payload.amount),
    transferDate,
    paymentFormat: payload.paymentFormat || 'MONEY',
    paymentMethod: (payload.paymentMethod || '').trim(),
    notes: (payload.notes || '').trim(),
  });

  await logActivity({
    action: 'PARTNER_TRANSFER_CREATED',
    entityType: 'Partner',
    entityId: fromDoc._id,
    summary: `Partner settlement: "${fromDoc.partnerName}" paid "${toDoc.partnerName}" ${transfer.amount}`,
    newValues: transfer.toObject(),
  });

  return transfer;
}

async function deletePartnerTransfer(transferId) {
  if (!mongoose.isValidObjectId(transferId)) {
    throw new AppError('Invalid transfer ID.', 400);
  }
  const transfer = await PartnerTransfer.findOne({ _id: transferId, isDeleted: false });
  if (!transfer) {
    throw new AppError('Partner transfer not found.', 404);
  }
  transfer.isDeleted = true;
  await transfer.save();
  return { deleted: true, id: transferId };
}

async function createPartner(payload) {
  const partner = await Partner.create(payload);

  await logActivity({
    action: 'PARTNER_CREATED',
    entityType: 'Partner',
    entityId: partner._id,
    summary: `Created partner "${partner.partnerName}" (${partner.username})`,
    newValues: partner.toObject(),
  });

  return partner;
}

async function updatePartner(id, payload) {
  const partner = await Partner.findOne({ _id: id, isDeleted: false });
  if (!partner) {
    throw new AppError('Partner not found.', 404);
  }

  const previousValues = partner.toObject();
  Object.assign(partner, payload);
  await partner.save();

  await logActivity({
    action: 'PARTNER_UPDATED',
    entityType: 'Partner',
    entityId: partner._id,
    summary: `Updated partner "${partner.partnerName}" (${partner.username})`,
    previousValues,
    newValues: partner.toObject(),
  });

  return partner;
}

async function deleteOrArchivePartner(id, { mode = 'archive' } = {}) {
  const partner = await Partner.findOne({ _id: id, isDeleted: false });
  if (!partner) {
    throw new AppError('Partner not found.', 404);
  }

  if (mode === 'delete') {
    const [linkedClients, linkedRecords] = await Promise.all([
      Client.countDocuments({
        isDeleted: false,
        $or: [{ partner: partner._id }, { 'partners.partner': partner._id }],
      }),
      Record.countDocuments({
        isDeleted: false,
        $or: [{ partner: partner._id }, { 'partnerSplits.partner': partner._id }],
      }),
    ]);
    if (linkedClients > 0 || linkedRecords > 0) {
      throw new AppError(
        `Partner is linked to ${linkedClients} client(s) and ${linkedRecords} record(s). Archive instead to preserve historical payouts.`,
        409
      );
    }
    const prev = partner.toObject();
    partner.isDeleted = true;
    partner.deletedAt = new Date();
    await partner.save();

    await logActivity({
      action: 'PARTNER_DELETED',
      entityType: 'Partner',
      entityId: partner._id,
      summary: `Deleted partner "${partner.partnerName}"`,
      previousValues: prev,
    });
    return { action: 'deleted', partner };
  }

  const nextStatus = partner.status === 'archived' ? 'active' : 'archived';
  const prevStatus = partner.status;
  partner.status = nextStatus;
  await partner.save();

  await logActivity({
    action: nextStatus === 'archived' ? 'PARTNER_ARCHIVED' : 'PARTNER_RESTORED',
    entityType: 'Partner',
    entityId: partner._id,
    summary: `${nextStatus === 'archived' ? 'Archived' : 'Restored'} partner "${partner.partnerName}"`,
    previousValues: { status: prevStatus },
    newValues: { status: nextStatus },
  });

  return { action: nextStatus, partner };
}

module.exports = {
  listPartners,
  listActivePartnersForSelect,
  getPartnerById,
  createPartner,
  updatePartner,
  deleteOrArchivePartner,
  createPartnerTransfer,
  deletePartnerTransfer,
};

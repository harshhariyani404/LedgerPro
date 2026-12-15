const mongoose = require('mongoose');
const Record = require('../models/Record');
const Client = require('../models/Client');
const Partner = require('../models/Partner');
const MasterData = require('../models/MasterData');
const { AppError } = require('../middleware/errorHandler');
const {
  calculateRecordAmounts,
  computeRecordPayTake,
  computeAmountPayTake,
  computeRemainingRatio,
  buildSettlementPayoutSummary,
  computeRecordPartnerTransfers,
  computeEqualPartnerSplitPercentages,
  mapRemarkToSettlementStatus,
} = require('./calculationEngine');
const { getOrCreateSettings } = require('./settingsService');
const { logActivity } = require('./activityLogService');

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildRecordFilter(filters = {}) {
  const query = { isDeleted: false };

  if (filters.search) {
    const rx = new RegExp(escapeRegex(filters.search.trim()), 'i');
    query.$or = [
      { username: rx },
      { clientNameSnapshot: rx },
      { partnerNameSnapshot: rx },
      { 'partnerSplits.partnerNameSnapshot': rx },
      { site: rx },
      { paymentMethod: rx },
      { notes: rx },
    ];
  }

  if (filters.startDate || filters.endDate) {
    query.startDate = {};
    if (filters.startDate) {
      const start = new Date(filters.startDate);
      start.setHours(0, 0, 0, 0);
      query.startDate.$gte = start;
    }
    if (filters.endDate) {
      const end = new Date(filters.endDate);
      end.setHours(23, 59, 59, 999);
      query.startDate.$lte = end;
    }
  }

  if (filters.clientId && mongoose.isValidObjectId(filters.clientId)) {
    query.client = new mongoose.Types.ObjectId(filters.clientId);
  }
  if (filters.partnerId && mongoose.isValidObjectId(filters.partnerId)) {
    const pid = new mongoose.Types.ObjectId(filters.partnerId);
    query.$and = query.$and || [];
    query.$and.push({
      $or: [{ partner: pid }, { 'partnerSplits.partner': pid }],
    });
  }
  if (filters.type) query.type = filters.type;
  if (filters.accountType) query.accountType = filters.accountType;
  if (filters.site) query.site = filters.site;
  if (filters.remark) query.remark = filters.remark;
  if (filters.paymentMethod) query.paymentMethod = filters.paymentMethod;
  if (filters.settlementStatus) query.settlementStatus = filters.settlementStatus;

  return query;
}

const ALLOWED_SORT_FIELDS = new Set([
  'startDate',
  'username',
  'type',
  'accountType',
  'site',
  'totalCredit',
  'availablePoints',
  'deposit',
  'withdraw',
  'casinoReport',
  'sportReport',
  'finalPoints',
  'ourSharePercentage',
  'ourShareAmount',
  'partnerShareAmount',
  'remark',
  'settlementStatus',
  'createdAt',
]);

function enrichRecordPartnerPayTake(record, convention) {
  const splits = Array.isArray(record.partnerSplits) ? record.partnerSplits : [];
  const pt = computeRecordPayTake(record, convention);
  const ratio = computeRemainingRatio(record);
  const payoutSummary = buildSettlementPayoutSummary({
    expectedShareAmount: record.ourShareAmount,
    settlementAmount: record.settledAmount,
    partnerSplits: record.partnerSplits,
    partner: record.partner,
    partnerNameSnapshot: record.partnerNameSnapshot,
    partnerSharePercentage: record.partnerSharePercentage,
    partnerShareAmount: record.partnerShareAmount,
    handledByPartner: record.handledByPartner,
    handledByPartnerName: record.handledByPartnerName,
    payTakeConvention: convention,
    settlementStatus: record.settlementStatus,
  });
  const mappedSplits = splits.map((sp) => {
    const shareAmt = Number(sp.shareAmount || 0);
    return {
      ...sp,
      remainingShareAmount: Number((shareAmt * ratio).toFixed(2)),
      settledShareAmount: Number((Math.abs(shareAmt) * (1 - ratio)).toFixed(2)),
      payTake: computeAmountPayTake(shareAmt * ratio, convention, record.settlementStatus),
    };
  });
  return {
    ...record,
    payTake: pt,
    payoutSummary,
    interPartnerTransfers: [],
    remainingFinalPoints: Number((Number(record.finalPoints || 0) * ratio).toFixed(2)),
    remainingShareAmount: pt.signedRemaining ?? 0,
    partnerSplits: mappedSplits,
  };
}

async function findExistingUserRecord({
  clientId = null,
  username = '',
  excludeId = null,
  onlyOpen = true,
} = {}) {
  const orConditions = [];
  if (clientId && mongoose.isValidObjectId(clientId)) {
    orConditions.push({ client: new mongoose.Types.ObjectId(clientId) });
  }
  const trimmedUsername = String(username || '').trim();
  if (trimmedUsername) {
    orConditions.push({ username: new RegExp(`^${escapeRegex(trimmedUsername)}$`, 'i') });
  }
  if (orConditions.length === 0) return null;

  const query = {
    isDeleted: false,
    ...(onlyOpen ? { settlementStatus: { $in: ['PENDING', 'HOLD'] } } : {}),
    $or: orConditions,
  };
  if (excludeId && mongoose.isValidObjectId(excludeId)) {
    query._id = { $ne: excludeId };
  }
  return Record.findOne(query)
    .populate('client', 'clientName username')
    .populate('partner', 'partnerName username')
    .sort({ updatedAt: -1, createdAt: -1 })
    .lean();
}

async function findPotentialDuplicate({ clientId = null, username, excludeId = null }) {
  return findExistingUserRecord({ clientId, username, excludeId, onlyOpen: false });
}

async function previewCalculation(payload) {
  const settings = await getOrCreateSettings();
  const calc = calculateRecordAmounts(
    {
      ...payload,
      isDirectDeposit: Boolean(payload.isDirectDeposit),
      sitePercentage: 0,
    },
    settings.calculationConfig
  );
  return {
    ...calc,
    shareLabel: settings.defaultShareLabel,
  };
}

async function listRecords(params = {}) {
  const query = buildRecordFilter(params);
  const safePage = Math.max(1, Number(params.page) || 1);
  const safeLimit = Math.min(200, Math.max(1, Number(params.limit) || 25));
  const skip = (safePage - 1) * safeLimit;

  const sortBy = ALLOWED_SORT_FIELDS.has(params.sortBy) ? params.sortBy : 'startDate';
  const sortOrder = params.sortOrder === 'asc' ? 1 : -1;
  const sort = { [sortBy]: sortOrder, _id: -1 };

  const [settings, items, total, summaryAgg, unsettledList] = await Promise.all([
    getOrCreateSettings(),
    Record.find(query)
      .populate('client', 'clientName username status')
      .populate('partner', 'partnerName username')
      .sort(sort)
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Record.countDocuments(query),
    Record.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          totalCredit: { $sum: '$totalCredit' },
          totalAvailablePoints: { $sum: '$availablePoints' },
          totalDeposit: { $sum: '$deposit' },
          totalWithdraw: { $sum: '$withdraw' },
          totalCasinoReport: { $sum: '$casinoReport' },
          totalSportReport: { $sum: '$sportReport' },
          totalFinalPoints: { $sum: '$finalPoints' },
          totalOurShareAmount: { $sum: '$ourShareAmount' },
          totalPartnerShareAmount: { $sum: '$partnerShareAmount' },
          totalNetShareAmount: { $sum: '$netShareAmount' },
          totalSettledAmount: {
            $sum: { $cond: [{ $ne: ['$settlementStatus', 'CANCELLED'] }, '$settledAmount', 0] },
          },
        },
      },
    ]),
    Record.find({ ...query, settlementStatus: { $in: ['PENDING', 'HOLD'] } })
      .select('ourShareAmount settledAmount settlementStatus')
      .lean(),
  ]);

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  let totalToPayClient = 0;
  let totalToTakeFromClient = 0;
  for (const r of unsettledList) {
    const pt = computeRecordPayTake(r, convention);
    if (pt.direction === 'PAY_TO_CLIENT') totalToPayClient += pt.amount;
    if (pt.direction === 'TAKE_FROM_CLIENT') totalToTakeFromClient += pt.amount;
  }

  const summary = {
    ...(summaryAgg[0] || {
      totalCredit: 0,
      totalAvailablePoints: 0,
      totalDeposit: 0,
      totalWithdraw: 0,
      totalCasinoReport: 0,
      totalSportReport: 0,
      totalFinalPoints: 0,
      totalOurShareAmount: 0,
      totalPartnerShareAmount: 0,
      totalNetShareAmount: 0,
      totalSettledAmount: 0,
    }),
    totalToPayClient,
    totalToTakeFromClient,
  };

  return {
    items: items.map((r) => enrichRecordPartnerPayTake(r, convention)),
    summary,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function getRecordById(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid record ID.', 400);
  }
  const [settings, record] = await Promise.all([
    getOrCreateSettings(),
    Record.findOne({ _id: id, isDeleted: false })
      .populate('client', 'clientName username')
      .populate('partner', 'partnerName username')
      .lean(),
  ]);
  if (!record) {
    throw new AppError('Record not found.', 404);
  }
  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  return enrichRecordPartnerPayTake(record, convention);
}

function isMasterAccountType(accountType) {
  return String(accountType || '').trim().toLowerCase() === 'master';
}

async function resolvePartnerSplitsInput(payload, clientDoc, { allowPartialSplit = false } = {}) {
  const inputSplits = [];

  if (Array.isArray(payload.partnerSplits) && payload.partnerSplits.length > 0) {
    const validRows = payload.partnerSplits.filter((sp) => sp.partnerId);
    const shouldAutoSplit =
      validRows.length > 0 &&
      validRows.every((sp) => sp.sharePercentage === undefined || sp.sharePercentage === null);
    const equalPcts = shouldAutoSplit
      ? computeEqualPartnerSplitPercentages(validRows.length, 100)
      : [];

    validRows.forEach((sp, idx) => {
      inputSplits.push({
        partnerId: sp.partnerId,
        sharePercentage: shouldAutoSplit ? equalPcts[idx] : Number(sp.sharePercentage || 0),
      });
    });
  } else if (payload.partnerId) {
    inputSplits.push({
      partnerId: payload.partnerId,
      sharePercentage: Number(payload.partnerSharePercentage ?? 100),
    });
  } else if (payload.partnerSplits === undefined && clientDoc) {
    if (Array.isArray(clientDoc.partners) && clientDoc.partners.length > 0) {
      const allZero = clientDoc.partners.every((cp) => Number(cp.sharePercentage || 0) === 0);
      const equalPcts = allZero
        ? computeEqualPartnerSplitPercentages(clientDoc.partners.length, 100)
        : [];
      clientDoc.partners.forEach((cp, idx) => {
        inputSplits.push({
          partnerId: cp.partner,
          sharePercentage: allZero ? equalPcts[idx] : Number(cp.sharePercentage || 0),
        });
      });
    } else if (clientDoc.partner) {
      inputSplits.push({
        partnerId: clientDoc.partner,
        sharePercentage: Number(clientDoc.partnerSharePercentage || 100),
      });
    }
  }

  const seen = new Set();
  const resolved = [];

  for (const item of inputSplits) {
    const pidStr = String(item.partnerId);
    if (!mongoose.isValidObjectId(pidStr)) {
      throw new AppError('Invalid partner selected.', 400);
    }
    if (seen.has(pidStr)) {
      throw new AppError('Duplicate partner in record splits.', 400);
    }
    seen.add(pidStr);
    const partnerDoc = await Partner.findOne({ _id: pidStr, isDeleted: false }).lean();
    if (!partnerDoc) {
      throw new AppError('Selected partner was not found.', 404);
    }
    resolved.push({
      partnerId: partnerDoc._id,
      partnerName: partnerDoc.partnerName,
      sharePercentage: item.sharePercentage,
    });
  }

  if (resolved.length > 0) {
    const totalPct = resolved.reduce((sum, item) => sum + Number(item.sharePercentage || 0), 0);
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

  return resolved;
}

async function resolveHandledByPartner(handledByPartnerId) {
  if (!handledByPartnerId) return null;
  if (!mongoose.isValidObjectId(handledByPartnerId)) {
    throw new AppError('Invalid Handled By partner selected.', 400);
  }
  const partnerDoc = await Partner.findOne({ _id: handledByPartnerId, isDeleted: false }).lean();
  if (!partnerDoc) {
    throw new AppError('Handled By partner was not found.', 404);
  }
  return partnerDoc;
}

async function createRecord(payload) {
  const settings = await getOrCreateSettings();

  let clientDoc = null;
  if (payload.clientId) {
    if (!mongoose.isValidObjectId(payload.clientId)) {
      throw new AppError('Invalid client selected.', 400);
    }
    clientDoc = await Client.findOne({ _id: payload.clientId, isDeleted: false });
    if (!clientDoc) {
      throw new AppError('Selected client was not found.', 404);
    }
  } else if (payload.username) {
    clientDoc = await Client.findOne({
      isDeleted: false,
      usernameNormalized: payload.username.trim().toLowerCase(),
    });
  }

  // Strictly 1 record per user: if user already has an active record, update it in place
  const existingRecord = await findExistingUserRecord({
    clientId: clientDoc?._id,
    username: payload.username,
  });
  if (existingRecord) {
    return updateRecord(existingRecord._id, payload);
  }

  const allowPartialSplit = isMasterAccountType(payload.accountType);
  const [resolvedSplits, handledByDoc] = await Promise.all([
    resolvePartnerSplitsInput(payload, clientDoc, { allowPartialSplit }),
    resolveHandledByPartner(payload.handledByPartnerId),
  ]);

  const isDirectDeposit = Boolean(payload.isDirectDeposit);
  const calc = calculateRecordAmounts(
    {
      isDirectDeposit,
      totalCredit: isDirectDeposit ? 0 : payload.totalCredit,
      availablePoints: payload.availablePoints,
      deposit: payload.deposit || 0,
      withdraw: payload.withdraw || 0,
      ourSharePercentage: payload.ourSharePercentage,
      partnerSplits: resolvedSplits,
      sitePercentage: 0,
    },
    settings.calculationConfig
  );

  const initialSettlementStatus = mapRemarkToSettlementStatus(payload.remark);
  const startDateObj = new Date(payload.startDate);
  if (Number.isNaN(startDateObj.getTime())) {
    throw new AppError('Invalid Start Date.', 400);
  }

  const initialSettledAmount =
    payload.settledAmount !== undefined
      ? Number(payload.settledAmount)
      : initialSettlementStatus === 'SETTLED'
      ? Math.abs(calc.ourShareAmount)
      : 0;

  const firstPartner = calc.partnerSplits[0] || null;
  const partnerNamesSummary = calc.partnerSplits.map((s) => s.partnerName).filter(Boolean).join(', ');

  const record = await Record.create({
    startDate: startDateObj,
    client: clientDoc ? clientDoc._id : null,
    clientNameSnapshot: clientDoc ? clientDoc.clientName : payload.username.trim(),
    username: payload.username.trim(),
    type: payload.type.trim(),
    accountType: payload.accountType.trim(),
    site: payload.site.trim(),
    isDirectDeposit,
    totalCredit: calc.totalCredit,
    originalTotalCredit: calc.totalCredit,
    creditSettledReduction: 0,
    availablePoints: calc.availablePoints,
    deposit: Number(payload.deposit || 0),
    withdraw: Number(payload.withdraw || 0),
    casinoReport: Number(payload.casinoReport || 0),
    sportReport: Number(payload.sportReport || 0),
    finalPoints: calc.finalPoints,
    ourSharePercentage: calc.ourSharePercentage,
    ourShareAmount: calc.ourShareAmount,
    partner: firstPartner ? firstPartner.partnerId : null,
    partnerNameSnapshot: partnerNamesSummary,
    partnerSharePercentage: calc.partnerSharePercentage,
    partnerShareAmount: calc.partnerShareAmount,
    partnerSplits: calc.partnerSplits.map((sp) => ({
      partner: sp.partnerId,
      partnerNameSnapshot: sp.partnerName,
      sharePercentage: sp.sharePercentage,
      shareAmount: sp.shareAmount,
    })),
    netShareAmount: calc.netShareAmount,
    uplinePercentage: calc.uplinePercentage,
    uplineAmount: calc.uplineAmount,
    shareLabelSnapshot: settings.defaultShareLabel,
    calculationSnapshot: calc.calculationSnapshot,
    remark: payload.remark.trim(),
    settlementStatus: initialSettlementStatus,
    settledAmount: initialSettledAmount,
    paymentFormat: payload.paymentFormat || '',
    paymentMethod: (payload.paymentMethod || '').trim(),
    handledByPartner: handledByDoc ? handledByDoc._id : null,
    handledByPartnerName: handledByDoc ? handledByDoc.partnerName : '',
    settledAt: initialSettlementStatus === 'SETTLED' ? new Date() : null,
    notes: payload.notes || '',
  });

  await logActivity({
    action: 'RECORD_CREATED',
    entityType: 'Record',
    entityId: record._id,
    summary: `Created record for "${record.username}" (${record.site}) — Share: ${record.ourShareAmount}`,
    newValues: record.toObject(),
  });

  return record;
}

async function updateRecord(id, payload) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid record ID.', 400);
  }

  const record = await Record.findOne({ _id: id, isDeleted: false });
  if (!record) {
    throw new AppError('Record not found.', 404);
  }

  const previousValues = record.toObject();
  const settings = await getOrCreateSettings();

  let clientDoc = null;
  if (payload.clientId) {
    clientDoc = await Client.findOne({ _id: payload.clientId, isDeleted: false });
  } else if (payload.username) {
    clientDoc = await Client.findOne({
      isDeleted: false,
      usernameNormalized: payload.username.trim().toLowerCase(),
    });
  }

  const allowPartialSplit = isMasterAccountType(payload.accountType);
  const [resolvedSplits, handledByDoc] = await Promise.all([
    resolvePartnerSplitsInput(payload, null, { allowPartialSplit }),
    payload.handledByPartnerId !== undefined
      ? resolveHandledByPartner(payload.handledByPartnerId)
      : Promise.resolve(undefined),
  ]);

  const isDirectDeposit =
    payload.isDirectDeposit !== undefined
      ? Boolean(payload.isDirectDeposit)
      : Boolean(record.isDirectDeposit);
  const calc = calculateRecordAmounts(
    {
      isDirectDeposit,
      totalCredit: isDirectDeposit ? 0 : payload.totalCredit,
      availablePoints: payload.availablePoints,
      deposit: payload.deposit || 0,
      withdraw: payload.withdraw || 0,
      ourSharePercentage: payload.ourSharePercentage,
      partnerSplits: resolvedSplits,
      sitePercentage: 0,
    },
    settings.calculationConfig
  );

  const startDateObj = new Date(payload.startDate);
  if (Number.isNaN(startDateObj.getTime())) {
    throw new AppError('Invalid Start Date.', 400);
  }

  const firstPartner = calc.partnerSplits[0] || null;
  const partnerNamesSummary = calc.partnerSplits.map((s) => s.partnerName).filter(Boolean).join(', ');

  record.startDate = startDateObj;
  record.client = clientDoc ? clientDoc._id : record.client;
  record.clientNameSnapshot = clientDoc ? clientDoc.clientName : payload.username.trim();
  record.username = payload.username.trim();
  record.type = payload.type.trim();
  record.accountType = payload.accountType.trim();
  record.site = payload.site.trim();
  record.isDirectDeposit = isDirectDeposit;
  record.totalCredit = calc.totalCredit;
  record.availablePoints = calc.availablePoints;
  record.deposit = Number(payload.deposit || 0);
  record.withdraw = Number(payload.withdraw || 0);
  record.casinoReport = Number(payload.casinoReport || 0);
  record.sportReport = Number(payload.sportReport || 0);
  record.finalPoints = calc.finalPoints;
  record.ourSharePercentage = calc.ourSharePercentage;
  record.ourShareAmount = calc.ourShareAmount;
  record.partner = firstPartner ? firstPartner.partnerId : null;
  record.partnerNameSnapshot = partnerNamesSummary;
  record.partnerSharePercentage = calc.partnerSharePercentage;
  record.partnerShareAmount = calc.partnerShareAmount;
  record.partnerSplits = calc.partnerSplits.map((sp) => ({
    partner: sp.partnerId,
    partnerNameSnapshot: sp.partnerName,
    sharePercentage: sp.sharePercentage,
    shareAmount: sp.shareAmount,
  }));
  record.netShareAmount = calc.netShareAmount;
  record.uplinePercentage = calc.uplinePercentage;
  record.uplineAmount = calc.uplineAmount;
  record.calculationSnapshot = calc.calculationSnapshot;
  record.remark = payload.remark.trim();
  record.paymentFormat = payload.paymentFormat !== undefined ? payload.paymentFormat : record.paymentFormat;
  record.paymentMethod = payload.paymentMethod !== undefined ? payload.paymentMethod.trim() : record.paymentMethod;
  if (handledByDoc !== undefined) {
    record.handledByPartner = handledByDoc ? handledByDoc._id : null;
    record.handledByPartnerName = handledByDoc ? handledByDoc.partnerName : '';
  }
  if (payload.settledAmount !== undefined) {
    record.settledAmount = Number(payload.settledAmount);
  }
  record.notes = payload.notes !== undefined ? payload.notes : record.notes;

  const nextRemark = payload.remark.trim();
  const nextStatus = mapRemarkToSettlementStatus(nextRemark);
  const creditChangedOnSettled =
    previousValues.settlementStatus === 'SETTLED' &&
    Math.abs(calc.totalCredit - Number(previousValues.totalCredit || 0)) >= 0.001 &&
    payload.settledAmount === undefined;

  if (creditChangedOnSettled && nextStatus === 'SETTLED') {
    record.remark = 'PENDING';
    record.settlementStatus = 'PENDING';
    record.settledAmount = 0;
    record.creditSettledReduction = 0;
    record.originalTotalCredit = calc.totalCredit;
    record.settledAt = null;
  } else if (previousValues.remark !== record.remark || previousValues.settlementStatus !== nextStatus) {
    record.settlementStatus = nextStatus;
    if (nextStatus === 'SETTLED' && record.settledAmount === 0) {
      record.settledAmount = Math.abs(record.ourShareAmount);
      record.settledAt = new Date();
    } else if (nextStatus !== 'SETTLED' && payload.settledAmount === undefined) {
      record.settledAmount = 0;
      record.creditSettledReduction = 0;
      record.originalTotalCredit = calc.totalCredit;
      record.settledAt = null;
    }
  }

  await record.save();

  await logActivity({
    action: 'RECORD_UPDATED',
    entityType: 'Record',
    entityId: record._id,
    summary: `Updated record for "${record.username}" (${record.site})`,
    previousValues,
    newValues: record.toObject(),
  });

  return record;
}

async function deleteRecord(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid record ID.', 400);
  }
  const record = await Record.findOne({ _id: id, isDeleted: false });
  if (!record) {
    throw new AppError('Record not found.', 404);
  }

  const prev = record.toObject();
  record.isDeleted = true;
  record.deletedAt = new Date();
  await record.save();

  await logActivity({
    action: 'RECORD_DELETED',
    entityType: 'Record',
    entityId: record._id,
    summary: `Deleted record for "${record.username}" (${record.site})`,
    previousValues: prev,
  });

  return { deleted: true, id };
}

async function syncRecordsWithDepositOrWithdraw() {
  const [settings, candidates] = await Promise.all([
    getOrCreateSettings(),
    Record.find({
      isDeleted: false,
      $or: [{ deposit: { $ne: 0 } }, { withdraw: { $ne: 0 } }],
    }),
  ]);

  let updatedCount = 0;
  for (const record of candidates) {
    const baseCredit =
      record.originalTotalCredit !== null && record.originalTotalCredit !== undefined
        ? record.originalTotalCredit
        : record.totalCredit;
    const partnerSplits =
      Array.isArray(record.partnerSplits) && record.partnerSplits.length > 0
        ? record.partnerSplits.map((sp) => ({
            partnerId: sp.partner,
            partnerName: sp.partnerNameSnapshot || '',
            sharePercentage: sp.sharePercentage || 0,
          }))
        : [];

    const calc = calculateRecordAmounts(
      {
        isDirectDeposit: Boolean(record.isDirectDeposit),
        totalCredit: baseCredit,
        availablePoints: record.availablePoints,
        deposit: record.deposit || 0,
        withdraw: record.withdraw || 0,
        ourSharePercentage: record.ourSharePercentage,
        partnerSharePercentage: record.partnerSharePercentage || 0,
        partnerSplits,
        sitePercentage: 0,
      },
      settings.calculationConfig
    );

    if (
      Math.abs((calc.finalPoints || 0) - (record.finalPoints || 0)) >= 0.01 ||
      Math.abs((calc.ourShareAmount || 0) - (record.ourShareAmount || 0)) >= 0.01
    ) {
      record.finalPoints = calc.finalPoints;
      record.ourShareAmount = calc.ourShareAmount;
      record.partnerShareAmount = calc.partnerShareAmount;
      if (calc.partnerSplits.length > 0) {
        record.partnerSplits = calc.partnerSplits.map((sp) => ({
          partner: sp.partnerId,
          partnerNameSnapshot: sp.partnerName,
          sharePercentage: sp.sharePercentage,
          shareAmount: sp.shareAmount,
        }));
      }
      record.netShareAmount = calc.netShareAmount;
      record.uplinePercentage = calc.uplinePercentage;
      record.uplineAmount = calc.uplineAmount;
      record.calculationSnapshot = calc.calculationSnapshot;
      await record.save();
      updatedCount += 1;
    }
  }
  return updatedCount;
}

async function quickAdjustRecord(
  id,
  { mode, creditDelta = 0, depositDelta = 0, availablePoints, alsoAdjustAvailable = true, notes } = {}
) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid record ID.', 400);
  }
  const record = await Record.findOne({ _id: id, isDeleted: false });
  if (!record) {
    throw new AppError('Record not found.', 404);
  }

  const previousValues = record.toObject();
  const settings = await getOrCreateSettings();

  let nextTotalCredit = Number(record.totalCredit || 0);
  let nextDeposit = Number(record.deposit || 0);
  const deltaAbs = Math.abs(Number(creditDelta || 0));
  let nextAvailable =
    availablePoints !== undefined && availablePoints !== null && availablePoints !== ''
      ? Number(availablePoints)
      : Number(record.availablePoints || 0);

  if (mode === 'D') {
    nextTotalCredit += deltaAbs;
    if (alsoAdjustAvailable && deltaAbs > 0) {
      nextAvailable += deltaAbs;
    }
    nextDeposit += Math.abs(Number(depositDelta || 0));
  } else if (mode === 'W') {
    nextTotalCredit = Math.max(0, nextTotalCredit - deltaAbs);
    if (alsoAdjustAvailable && deltaAbs > 0) {
      nextAvailable = Math.max(0, nextAvailable - deltaAbs);
    }
  }

  const partnerSplits =
    Array.isArray(record.partnerSplits) && record.partnerSplits.length > 0
      ? record.partnerSplits.map((sp) => ({
          partnerId: sp.partner,
          partnerName: sp.partnerNameSnapshot || '',
          sharePercentage: sp.sharePercentage || 0,
        }))
      : record.partner
      ? [
          {
            partnerId: record.partner,
            partnerName: record.partnerNameSnapshot || '',
            sharePercentage: record.partnerSharePercentage || 100,
          },
        ]
      : [];

  const calc = calculateRecordAmounts(
    {
      isDirectDeposit: Boolean(record.isDirectDeposit),
      totalCredit: nextTotalCredit,
      availablePoints: nextAvailable,
      deposit: nextDeposit,
      withdraw: record.withdraw || 0,
      ourSharePercentage: record.ourSharePercentage,
      partnerSplits,
      sitePercentage: 0,
    },
    settings.calculationConfig
  );

  record.totalCredit = calc.totalCredit;
  record.availablePoints = calc.availablePoints;
  record.deposit = nextDeposit;
  record.finalPoints = calc.finalPoints;
  record.ourShareAmount = calc.ourShareAmount;
  record.partnerShareAmount = calc.partnerShareAmount;
  record.partnerSplits = calc.partnerSplits.map((sp) => ({
    partner: sp.partnerId,
    partnerNameSnapshot: sp.partnerName,
    sharePercentage: sp.sharePercentage,
    shareAmount: sp.shareAmount,
  }));
  record.netShareAmount = calc.netShareAmount;
  record.uplinePercentage = 0;
  record.uplineAmount = 0;
  record.calculationSnapshot = calc.calculationSnapshot;

  if (Math.abs(calc.ourShareAmount || 0) >= 0.01) {
    record.settlementStatus = 'PENDING';
    record.remark = 'PENDING';
    record.settledAmount = 0;
    record.creditSettledReduction = 0;
    record.originalTotalCredit = calc.totalCredit;
    record.settledAt = null;
  } else {
    record.settlementStatus = 'SETTLED';
    record.remark = 'SETTLE';
    record.settledAmount = 0;
    record.creditSettledReduction = 0;
    record.originalTotalCredit = calc.totalCredit;
  }
  if (notes !== undefined && notes !== '') {
    record.notes = notes;
  }

  await record.save();

  await logActivity({
    action: 'RECORD_UPDATED',
    entityType: 'Record',
    entityId: record._id,
    summary: `Quick ${mode} adjustment for "${record.username}": Credit ${record.totalCredit}, Avail ${record.availablePoints}`,
    previousValues,
    newValues: record.toObject(),
  });

  return record;
}

module.exports = {
  buildRecordFilter,
  listRecords,
  getRecordById,
  findExistingUserRecord,
  findPotentialDuplicate,
  previewCalculation,
  createRecord,
  updateRecord,
  quickAdjustRecord,
  deleteRecord,
  syncRecordsWithDepositOrWithdraw,
  mapRemarkToSettlementStatus,
};

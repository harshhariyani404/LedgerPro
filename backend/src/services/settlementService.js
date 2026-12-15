const mongoose = require('mongoose');
const Decimal = require('decimal.js');
const Record = require('../models/Record');
const Client = require('../models/Client');
const Partner = require('../models/Partner');
const Settlement = require('../models/Settlement');
const { AppError } = require('../middleware/errorHandler');
const { buildRecordFilter } = require('./recordService');
const { logActivity } = require('./activityLogService');
const { getOrCreateSettings } = require('./settingsService');
const {
  buildDateRangeFilter,
  toObjectIdOrNull,
  normalizePaymentFormat,
} = require('../utils/queryHelpers');
const {
  calculateRecordAmounts,
  computeRecordPayTake,
  computeAmountPayTake,
  buildSettlementPayoutSummary,
  computeRecordPartnerTransfers,
  computeEqualPartnerSplitPercentages,
} = require('./calculationEngine');

async function listSettlementRecords(query = {}) {
  const filter = buildRecordFilter(query);
  const pageNum = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(query.limit) || 25));
  const skip = (pageNum - 1) * pageSize;

  const [settings, items, total, summaryAgg] = await Promise.all([
    getOrCreateSettings(),
    Record.find(filter)
      .populate('client', 'clientName username status')
      .sort({ startDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    Record.countDocuments(filter),
    Record.aggregate([
      { $match: filter },
      {
        $group: {
          _id: '$settlementStatus',
          count: { $sum: 1 },
          expectedShare: { $sum: '$ourShareAmount' },
          settledAmount: { $sum: '$settledAmount' },
        },
      },
    ]),
  ]);

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const summary = {
    SETTLED: { count: 0, expectedShare: 0, settledAmount: 0 },
    PENDING: { count: 0, expectedShare: 0, settledAmount: 0 },
    HOLD: { count: 0, expectedShare: 0, settledAmount: 0 },
    CANCELLED: { count: 0, expectedShare: 0, settledAmount: 0 },
  };
  for (const row of summaryAgg) {
    if (summary[row._id]) {
      summary[row._id] = {
        count: row.count,
        expectedShare: row.expectedShare,
        settledAmount: row.settledAmount,
      };
    }
  }

  return {
    items: items.map((r) => ({
      ...r,
      payTake: computeRecordPayTake(r, convention),
      payoutSummary: buildSettlementPayoutSummary({
        expectedShareAmount: r.ourShareAmount,
        settlementAmount: r.settledAmount,
        partnerSplits: r.partnerSplits,
        partner: r.partner,
        partnerNameSnapshot: r.partnerNameSnapshot,
        partnerSharePercentage: r.partnerSharePercentage,
        partnerShareAmount: r.partnerShareAmount,
        payTakeConvention: convention,
        settlementStatus: r.settlementStatus,
      }),
    })),
    summary,
    pagination: {
      page: pageNum,
      limit: pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

function computeSettlementTransition(record, payload = {}) {
  const absExpected = Math.abs(Number(record.ourShareAmount || 0));
  const prevSettled = Math.abs(Number(record.settledAmount || 0));
  const prevReduction = Math.abs(Number(record.creditSettledReduction || 0));
  const currentTotalCredit = Number(record.totalCredit || 0);

  let nextSettledAmount = prevSettled;
  let nextStatus = payload.status;
  let paymentAmountNow = 0;

  if (payload.status === 'CANCELLED') {
    nextStatus = 'CANCELLED';
    nextSettledAmount = 0;
  } else if (payload.paymentAmount !== undefined) {
    paymentAmountNow = Math.abs(Number(payload.paymentAmount || 0));
    nextSettledAmount = new Decimal(prevSettled)
      .plus(paymentAmountNow)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toNumber();
    if (payload.status === 'HOLD') {
      nextStatus = 'HOLD';
    } else if (nextSettledAmount >= absExpected - 0.0001) {
      nextStatus = 'SETTLED';
    } else {
      nextStatus = 'PENDING';
    }
  } else if (payload.status === 'SETTLED') {
    nextSettledAmount =
      payload.settledAmount !== undefined ? Math.abs(Number(payload.settledAmount)) : absExpected;
    paymentAmountNow = Math.max(0, new Decimal(nextSettledAmount).minus(prevSettled).toNumber());
  } else if (payload.settledAmount !== undefined) {
    nextSettledAmount = Math.abs(Number(payload.settledAmount));
    paymentAmountNow = Math.max(0, new Decimal(nextSettledAmount).minus(prevSettled).toNumber());
  } else {
    nextSettledAmount = 0;
  }

  let nextTotalCredit = currentTotalCredit;
  let nextCreditReduction = prevReduction;
  let creditDeductedNow = 0;
  let originalTotalCredit =
    record.originalTotalCredit !== null && record.originalTotalCredit !== undefined
      ? record.originalTotalCredit
      : currentTotalCredit;

  if (nextSettledAmount === 0 && prevReduction > 0) {
    // Settlement reverted/cancelled -> restore previously deducted credit
    nextTotalCredit = new Decimal(currentTotalCredit)
      .plus(prevReduction)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toNumber();
    nextCreditReduction = 0;
  } else {
    const deltaSettled = new Decimal(nextSettledAmount)
      .minus(prevSettled)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toNumber();
    if (deltaSettled > 0 && payload.deductFromCredit !== false) {
      creditDeductedNow = deltaSettled;
      nextTotalCredit = new Decimal(currentTotalCredit)
        .minus(deltaSettled)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber();
      nextCreditReduction = new Decimal(prevReduction)
        .plus(deltaSettled)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toNumber();
    }
  }

  return {
    nextStatus,
    nextSettledAmount,
    paymentAmountNow,
    creditDeductedNow,
    nextTotalCredit,
    nextCreditReduction,
    originalTotalCredit,
  };
}

function parseOptionalDate(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) {
    throw new AppError('Invalid record created date.', 400);
  }
  return d;
}

async function updateSettlementStatus(recordId, payload) {
  if (!mongoose.Types.ObjectId.isValid(recordId)) {
    throw new AppError('Invalid record ID.', 400);
  }

  const record = await Record.findOne({ _id: recordId, isDeleted: false });
  if (!record) {
    throw new AppError('Record not found.', 404);
  }

  const previousStatus = record.settlementStatus;
  const previousSettledAmount = record.settledAmount;
  const previousTotalCredit = record.totalCredit;
  const previousAvailablePoints = record.availablePoints;
  const settlementDate = payload.settlementDate ? new Date(payload.settlementDate) : new Date();
  if (Number.isNaN(settlementDate.getTime())) {
    throw new AppError('Invalid settlement date.', 400);
  }
  const recordDate = parseOptionalDate(payload.recordCreatedDate);

  const settings = await getOrCreateSettings();
  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const expectedBefore = Number(record.ourShareAmount || 0);
  const absExpectedBefore = Math.abs(expectedBefore);
  const prevSettledBefore = Math.abs(Number(record.settledAmount || 0));
  const basePtBefore = computeAmountPayTake(expectedBefore, convention, 'PENDING');
  const baseDirBefore = basePtBefore.direction === 'SETTLED' ? null : basePtBefore.direction;

  let handledByDoc = undefined;
  if (payload.handledByPartnerId !== undefined) {
    if (payload.handledByPartnerId) {
      if (!mongoose.isValidObjectId(payload.handledByPartnerId)) {
        throw new AppError('Invalid partner selected for settlement handler.', 400);
      }
      handledByDoc = await Partner.findOne({ _id: payload.handledByPartnerId, isDeleted: false }).lean();
      if (!handledByDoc) {
        throw new AppError('Selected settlement handler partner not found.', 404);
      }
    } else {
      handledByDoc = null;
    }
  }

  const transition = computeSettlementTransition(record, payload);
  const paymentNow =
    payload.status === 'CANCELLED'
      ? 0
      : transition.paymentAmountNow > 0
      ? transition.paymentAmountNow
      : payload.status === 'SETTLED' && prevSettledBefore === 0
      ? absExpectedBefore
      : 0;

  const payout = buildSettlementPayoutSummary({
    expectedShareAmount: expectedBefore,
    settlementAmount: paymentNow > 0 ? paymentNow : transition.nextSettledAmount,
    partnerSplits: record.partnerSplits,
    partner: record.partner,
    partnerNameSnapshot: record.partnerNameSnapshot,
    partnerSharePercentage: record.partnerSharePercentage,
    partnerShareAmount: record.partnerShareAmount,
    payTakeConvention: convention,
    settlementStatus: payload.status === 'CANCELLED' ? 'CANCELLED' : 'SETTLED',
  });

  let finalNextStatus = transition.nextStatus;
  let finalSettledOnRecord = transition.nextSettledAmount;
  let creditDeductedNow = transition.creditDeductedNow;

  if (payload.deductFromCredit !== false && paymentNow > 0 && baseDirBefore) {
    const applyAmt = Math.min(paymentNow, Math.max(0, absExpectedBefore - prevSettledBefore) || paymentNow);
    creditDeductedNow = applyAmt;
    const formula = settings?.calculationConfig?.finalPointsFormula || 'AVAILABLE_MINUS_CREDIT';
    const expectedSign = expectedBefore >= 0 ? 1 : -1;
    // Keep CR (totalCredit) intact and move availablePoints (Current Pts) back toward CR:
    // - If client lost (e.g. -100,000) and paid 100,000 -> revive +100,000 tokens in Current Pts (e.g. 400,000 -> 500,000)
    // - If client won (e.g. +100,000) and got paid 100,000 -> deduct 100,000 winning tokens from Current Pts (600,000 -> 500,000)
    const availableDelta =
      formula === 'CREDIT_MINUS_AVAILABLE'
        ? expectedSign * applyAmt
        : -expectedSign * applyAmt;

    record.availablePoints = new Decimal(record.availablePoints || 0)
      .plus(availableDelta)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toNumber();

    const splitInputs =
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

    const recalc = calculateRecordAmounts(
      {
        isDirectDeposit: Boolean(record.isDirectDeposit),
        totalCredit: record.totalCredit,
        availablePoints: record.availablePoints,
        deposit: record.deposit || 0,
        withdraw: record.withdraw || 0,
        ourSharePercentage: record.ourSharePercentage,
        partnerSplits: splitInputs,
        sitePercentage: 0,
      },
      settings.calculationConfig
    );

    record.finalPoints = recalc.finalPoints;
    record.ourShareAmount = recalc.ourShareAmount;
    record.partnerShareAmount = recalc.partnerShareAmount;
    record.partnerSplits = recalc.partnerSplits.map((sp) => ({
      partner: sp.partnerId,
      partnerNameSnapshot: sp.partnerName,
      sharePercentage: sp.sharePercentage,
      shareAmount: sp.shareAmount,
    }));
    record.netShareAmount = recalc.netShareAmount;
    record.uplinePercentage = 0;
    record.uplineAmount = 0;
    record.calculationSnapshot = recalc.calculationSnapshot;
    record.originalTotalCredit = record.totalCredit;
    record.creditSettledReduction = 0;
    finalSettledOnRecord = 0;
    finalNextStatus =
      Math.abs(recalc.ourShareAmount || 0) < 0.01
        ? 'SETTLED'
        : payload.status === 'HOLD'
        ? 'HOLD'
        : 'PENDING';
  } else {
    record.originalTotalCredit = transition.originalTotalCredit;
    record.totalCredit = transition.nextTotalCredit;
    record.creditSettledReduction = transition.nextCreditReduction;
  }

  record.settlementStatus = finalNextStatus;
  record.settledAmount = finalSettledOnRecord;
  record.paymentFormat = normalizePaymentFormat(
    payload.paymentFormat !== undefined ? payload.paymentFormat : record.paymentFormat
  );
  record.paymentMethod =
    payload.paymentMethod !== undefined ? String(payload.paymentMethod || '').trim() : record.paymentMethod;
  if (handledByDoc !== undefined) {
    record.handledByPartner = handledByDoc ? handledByDoc._id : null;
    record.handledByPartnerName = handledByDoc ? handledByDoc.partnerName : '';
  }
  record.settledAt = finalNextStatus === 'SETTLED' ? settlementDate : null;
  record.settlementNotes = payload.notes || '';

  if (payload.updateRecordRemark !== false) {
    record.remark = finalNextStatus === 'SETTLED' ? 'SETTLE' : finalNextStatus;
  }

  await record.save();

  const historyEntry = await Settlement.create({
    record: record._id,
    client: record.client,
    username: record.username,
    previousStatus,
    newStatus: finalNextStatus,
    settlementDate,
    recordDate,
    expectedShareAmount: expectedBefore,
    settledAmount: paymentNow > 0 ? paymentNow : finalSettledOnRecord,
    paymentAmount: paymentNow,
    creditDeductedAmount: creditDeductedNow,
    direction: payout.direction || '',
    userGetsAmount: payout.userGetsAmount || 0,
    partnersTotalGetsAmount: payout.partnersTotalGetsAmount || 0,
    partnerPayouts: (payout.partnerPayouts || []).map((pp) => ({
      partner: toObjectIdOrNull(pp.partnerId),
      partnerName: pp.partnerName || '',
      sharePercentage: pp.sharePercentage || 0,
      amount: pp.amount || 0,
      role: pp.role || 'PARTNER_GETS',
    })),
    paymentFormat: normalizePaymentFormat(record.paymentFormat),
    paymentMethod: record.paymentMethod || '',
    handledByPartner: record.handledByPartner || null,
    handledByPartnerName: record.handledByPartnerName || '',
    notes: payload.notes || '',
  });

  await logActivity({
    action: 'SETTLEMENT_UPDATED',
    entityType: 'Settlement',
    entityId: record._id,
    summary: `Settled ${paymentNow} for "${record.username}" -> ${finalNextStatus} (CR: ${record.totalCredit}, Avail: ${record.availablePoints})`,
    previousValues: {
      settlementStatus: previousStatus,
      settledAmount: previousSettledAmount,
      totalCredit: previousTotalCredit,
      availablePoints: previousAvailablePoints,
    },
    newValues: {
      settlementStatus: finalNextStatus,
      paymentAmount: paymentNow,
      totalCredit: record.totalCredit,
      availablePoints: record.availablePoints,
      settlementDate,
      notes: payload.notes || '',
    },
  });

  return { record, historyEntry };
}

async function getSettlementHistory(query = {}) {
  const filter = {};
  if (query.recordId && mongoose.Types.ObjectId.isValid(query.recordId)) {
    filter.record = new mongoose.Types.ObjectId(query.recordId);
  }
  if (query.clientId && mongoose.Types.ObjectId.isValid(query.clientId)) {
    filter.client = new mongoose.Types.ObjectId(query.clientId);
  }
  if (query.status) {
    filter.newStatus = query.status;
  }
  const setHistoryRange = buildDateRangeFilter('settlementDate', query.startDate, query.endDate);
  if (setHistoryRange) {
    Object.assign(filter, setHistoryRange);
  }

  const pageNum = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const skip = (pageNum - 1) * pageSize;

  const [settings, items, total] = await Promise.all([
    getOrCreateSettings(),
    Settlement.find(filter)
      .populate('client', 'clientName username status')
      .populate(
        'record',
        'startDate site totalCredit availablePoints finalPoints ourShareAmount partnerSplits partner partnerNameSnapshot partnerSharePercentage partnerShareAmount'
      )
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    Settlement.countDocuments(filter),
  ]);

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const enrichedItems = items.map((h) => {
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

  return {
    items: enrichedItems,
    pagination: {
      page: pageNum,
      limit: pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

async function getClientSettlementTotals(query = {}) {
  const filter = buildRecordFilter(query);
  const rows = await Record.aggregate([
    { $match: filter },
    {
      $group: {
        _id: {
          client: '$client',
          username: '$username',
          clientName: '$clientNameSnapshot',
        },
        recordCount: { $sum: 1 },
        expectedShareAmount: { $sum: '$ourShareAmount' },
        settledAmount: {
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
        holdAmount: {
          $sum: { $cond: [{ $eq: ['$settlementStatus', 'HOLD'] }, '$ourShareAmount', 0] },
        },
        settledCount: { $sum: { $cond: [{ $eq: ['$settlementStatus', 'SETTLED'] }, 1, 0] } },
        pendingCount: { $sum: { $cond: [{ $eq: ['$settlementStatus', 'PENDING'] }, 1, 0] } },
      },
    },
    { $sort: { pendingAmount: -1, expectedShareAmount: -1 } },
    {
      $project: {
        _id: 0,
        clientId: '$_id.client',
        username: '$_id.username',
        clientName: '$_id.clientName',
        recordCount: 1,
        expectedShareAmount: 1,
        settledAmount: 1,
        pendingAmount: 1,
        holdAmount: 1,
        settledCount: 1,
        pendingCount: 1,
      },
    },
  ]);

  return rows;
}

async function getSettlementOverview(query = {}) {
  const match = buildRecordFilter(query);
  const settings = await getOrCreateSettings();
  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';

  const settlementMatch = { newStatus: { $ne: 'CANCELLED' } };
  const clientObjId = toObjectIdOrNull(query.clientId);
  if (clientObjId) {
    settlementMatch.client = clientObjId;
  }
  const overviewDateRange = buildDateRangeFilter('settlementDate', query.startDate, query.endDate);
  if (overviewDateRange) {
    Object.assign(settlementMatch, overviewDateRange);
  }

  const [
    statusBreakdown,
    clientWise,
    dateWise,
    pendingRecords,
    allRecordsForPayTake,
    paymentMethodBreakdown,
    settlementTotalsAgg,
    settlementByClientAgg,
  ] = await Promise.all([
    Record.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$settlementStatus',
          count: { $sum: 1 },
          shareAmount: { $sum: '$ourShareAmount' },
          settledAmount: { $sum: '$settledAmount' },
        },
      },
    ]),
    Record.aggregate([
      { $match: match },
      {
        $group: {
          _id: { client: '$client', username: '$username' },
          clientName: { $first: '$clientNameSnapshot' },
          totalRecords: { $sum: 1 },
          totalCredit: { $sum: '$totalCredit' },
          totalShareAmount: { $sum: '$ourShareAmount' },
          settledAmount: {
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
          pendingCount: {
            $sum: { $cond: [{ $in: ['$settlementStatus', ['PENDING', 'HOLD']] }, 1, 0] },
          },
        },
      },
      { $sort: { pendingAmount: -1, totalShareAmount: -1 } },
      { $limit: 100 },
    ]),
    Record.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$startDate' } },
          totalRecords: { $sum: 1 },
          totalShareAmount: { $sum: '$ourShareAmount' },
          settledAmount: {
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
      { $sort: { _id: -1 } },
      { $limit: 60 },
    ]),
    Record.find({ ...match, settlementStatus: { $in: ['PENDING', 'HOLD'] } })
      .populate('client', 'clientName username status')
      .sort({ startDate: -1 })
      .limit(100)
      .lean(),
    Record.find({ ...match, settlementStatus: { $in: ['PENDING', 'HOLD'] } })
      .select('client username ourShareAmount settledAmount settlementStatus')
      .lean(),
    Settlement.aggregate([
      { $match: { ...settlementMatch, paymentAmount: { $gt: 0 } } },
      {
        $group: {
          _id: {
            paymentFormat: { $ifNull: ['$paymentFormat', ''] },
            paymentMethod: { $ifNull: ['$paymentMethod', 'Unspecified'] },
          },
          count: { $sum: 1 },
          totalAmount: { $sum: '$paymentAmount' },
        },
      },
      { $sort: { totalAmount: -1 } },
    ]),
    Settlement.aggregate([
      { $match: { ...settlementMatch, paymentAmount: { $gt: 0 } } },
      {
        $group: {
          _id: null,
          totalSettledAmount: { $sum: '$paymentAmount' },
          count: { $sum: 1 },
        },
      },
    ]),
    Settlement.aggregate([
      { $match: { ...settlementMatch, paymentAmount: { $gt: 0 } } },
      {
        $group: {
          _id: { client: '$client', username: '$username' },
          settledAmount: { $sum: '$paymentAmount' },
        },
      },
    ]),
  ]);

  let totalToPayClient = 0;
  let totalToTakeFromClient = 0;
  const clientPayTakeMap = new Map();

  for (const r of allRecordsForPayTake) {
    const pt = computeRecordPayTake(r, convention);
    const key = `${r.client || ''}:${r.username}`;
    if (!clientPayTakeMap.has(key)) {
      clientPayTakeMap.set(key, { toPayClient: 0, toTakeFromClient: 0 });
    }
    const bucket = clientPayTakeMap.get(key);
    if (pt.direction === 'PAY_TO_CLIENT') {
      totalToPayClient += pt.amount;
      bucket.toPayClient += pt.amount;
    } else if (pt.direction === 'TAKE_FROM_CLIENT') {
      totalToTakeFromClient += pt.amount;
      bucket.toTakeFromClient += pt.amount;
    }
  }

  const settledClientMap = new Map(
    settlementByClientAgg.map((s) => [`${s._id.client || ''}:${s._id.username}`, s.settledAmount || 0])
  );
  const clientIdsInWise = clientWise.map((c) => c._id.client).filter(Boolean);
  const clientDocsInWise = clientIdsInWise.length
    ? await Client.find({ _id: { $in: clientIdsInWise }, isDeleted: false }).select('status').lean()
    : [];
  const clientStatusMap = new Map(clientDocsInWise.map((c) => [String(c._id), c.status]));
  const totalSettledFromHistory = settlementTotalsAgg[0]?.totalSettledAmount || 0;
  const settledHistoryCount = settlementTotalsAgg[0]?.count || 0;
  const totalSettledAll =
    totalSettledFromHistory > 0
      ? totalSettledFromHistory
      : statusBreakdown.reduce((sum, s) => sum + Number(s.settledAmount || 0), 0);
  const settledRowCount =
    settledHistoryCount > 0
      ? settledHistoryCount
      : statusBreakdown.find((s) => s._id === 'SETTLED')?.count || 0;

  return {
    statusBreakdown,
    payTakeTotals: {
      totalToPayClient,
      totalToTakeFromClient,
      netBalance: totalToPayClient - totalToTakeFromClient,
      totalSettledAmount: totalSettledAll,
      settledCount: settledRowCount,
      convention,
    },
    paymentMethodBreakdown: paymentMethodBreakdown.map((pm) => ({
      paymentFormat: pm._id.paymentFormat || 'MONEY',
      paymentMethod: pm._id.paymentMethod || 'Unspecified',
      count: pm.count,
      totalAmount: pm.totalAmount,
    })),
    clientWise: clientWise.map((c) => {
      const key = `${c._id.client || ''}:${c._id.username}`;
      const pt = clientPayTakeMap.get(key) || { toPayClient: 0, toTakeFromClient: 0 };
      const net = pt.toPayClient - pt.toTakeFromClient;
      const histSettled = settledClientMap.get(key) || 0;
      return {
        clientId: c._id.client,
        username: c._id.username,
        clientName: c.clientName || c._id.username,
        clientStatus: c._id.client ? clientStatusMap.get(String(c._id.client)) || 'active' : 'active',
        totalRecords: c.totalRecords,
        totalCredit: c.totalCredit || 0,
        totalShareAmount: c.totalShareAmount,
        settledAmount: Math.max(c.settledAmount || 0, histSettled),
        pendingAmount: pt.toPayClient + pt.toTakeFromClient,
        pendingCount: c.pendingCount,
        toPayClient: pt.toPayClient,
        toTakeFromClient: pt.toTakeFromClient,
        netDirection: Math.abs(net) < 0.0001 ? 'SETTLED' : net > 0 ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT',
        netAmount: Math.abs(net),
      };
    }),
    dateWise: dateWise.map((d) => ({
      date: d._id,
      totalRecords: d.totalRecords,
      totalShareAmount: d.totalShareAmount,
      settledAmount: d.settledAmount,
      pendingAmount: d.pendingAmount,
    })),
    pendingRecords: pendingRecords.map((r) => ({
      ...r,
      payTake: computeRecordPayTake(r, convention),
      payoutSummary: buildSettlementPayoutSummary({
        expectedShareAmount: r.ourShareAmount,
        settlementAmount: r.settledAmount,
        partnerSplits: r.partnerSplits,
        partner: r.partner,
        partnerNameSnapshot: r.partnerNameSnapshot,
        partnerSharePercentage: r.partnerSharePercentage,
        partnerShareAmount: r.partnerShareAmount,
        payTakeConvention: convention,
        settlementStatus: r.settlementStatus,
      }),
    })),
  };
}

async function createDirectSettlement(payload) {
  const settlementDate = payload.settlementDate ? new Date(payload.settlementDate) : new Date();
  if (Number.isNaN(settlementDate.getTime())) {
    throw new AppError('Invalid settlement date.', 400);
  }
  const recordDate = parseOptionalDate(payload.recordCreatedDate);

  let clientDoc = null;
  if (payload.clientId) {
    if (!mongoose.isValidObjectId(payload.clientId)) {
      throw new AppError('Invalid client ID.', 400);
    }
    clientDoc = await Client.findOne({ _id: payload.clientId, isDeleted: false })
      .populate('partner', 'partnerName')
      .populate('partners.partner', 'partnerName')
      .lean();
  } else if (payload.username) {
    clientDoc = await Client.findOne({
      isDeleted: false,
      usernameNormalized: payload.username.trim().toLowerCase(),
    })
      .populate('partner', 'partnerName')
      .populate('partners.partner', 'partnerName')
      .lean();
  }

  const resolvedUsername = clientDoc ? clientDoc.username : String(payload.username || '').trim();
  if (!resolvedUsername) {
    throw new AppError('Please select a Client or enter a Username.', 400);
  }

  const settings = await getOrCreateSettings();
  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  let remainingToApply = Math.abs(Number(payload.amount || 0));
  if (remainingToApply <= 0) {
    throw new AppError('Settlement amount must be greater than 0.', 400);
  }

  // First apply FIFO to matching open PENDING/HOLD records for this client
  const openQuery = {
    isDeleted: false,
    settlementStatus: { $in: ['PENDING', 'HOLD'] },
    ...(clientDoc ? { client: clientDoc._id } : { username: resolvedUsername }),
  };
  const openRecords = await Record.find(openQuery).sort({ startDate: 1, createdAt: 1 }).lean();
  const updatedRecords = [];

  for (const r of openRecords) {
    if (remainingToApply < 0.0001) break;
    const pt = computeRecordPayTake(r, convention);
    if (pt.direction !== payload.direction || pt.amount <= 0) continue;

    const applyChunk = Math.min(remainingToApply, pt.amount);
    const res = await updateSettlementStatus(String(r._id), {
      status: 'SETTLED',
      paymentAmount: applyChunk,
      deductFromCredit: payload.deductFromCredit !== false,
      settlementDate,
      recordCreatedDate: payload.recordCreatedDate || r.startDate || null,
      paymentFormat: payload.paymentFormat || 'MONEY',
      paymentMethod: payload.paymentMethod || '',
      handledByPartnerId: payload.handledByPartnerId || null,
      notes: payload.notes || '',
      updateRecordRemark: true,
    });
    updatedRecords.push(res.record);
    remainingToApply = new Decimal(remainingToApply).minus(applyChunk).toDecimalPlaces(2).toNumber();
  }

  // If no matching open records remain (or surplus advance settlement), record an explicit settled entry
  let createdRecord = null;
  if (remainingToApply > 0.0001) {
    let handledByDoc = null;
    if (payload.handledByPartnerId) {
      if (!mongoose.isValidObjectId(payload.handledByPartnerId)) {
        throw new AppError('Invalid partner selected for handler.', 400);
      }
      handledByDoc = await Partner.findOne({ _id: payload.handledByPartnerId, isDeleted: false }).lean();
    }

    const isPositiveSign =
      convention === 'POSITIVE_TAKE_FROM_CLIENT'
        ? payload.direction === 'TAKE_FROM_CLIENT'
        : payload.direction === 'PAY_TO_CLIENT';
    const signedAmount = isPositiveSign ? remainingToApply : -remainingToApply;

    let partnerSplitsInput = [];
    if (Array.isArray(clientDoc?.partners) && clientDoc.partners.length > 0) {
      const allZero = clientDoc.partners.every((cp) => Number(cp.sharePercentage || 0) === 0);
      const equalPcts = allZero
        ? computeEqualPartnerSplitPercentages(clientDoc.partners.length, 100)
        : [];
      partnerSplitsInput = clientDoc.partners
        .filter((cp) => cp.partner)
        .map((cp, idx) => ({
          partnerId: cp.partner._id || cp.partner,
          partnerName: cp.partner.partnerName || '',
          sharePercentage: allZero ? equalPcts[idx] : Number(cp.sharePercentage || 0),
        }));
    } else if (clientDoc?.partner) {
      partnerSplitsInput = [
        {
          partnerId: clientDoc.partner._id || clientDoc.partner,
          partnerName: clientDoc.partner.partnerName || '',
          sharePercentage: Number(clientDoc.partnerSharePercentage || 100),
        },
      ];
    }

    const initialCredit = payload.deductFromCredit !== false ? 0 : remainingToApply;
    const availableForSigned =
      settings?.calculationConfig?.finalPointsFormula === 'CREDIT_MINUS_AVAILABLE'
        ? initialCredit - signedAmount
        : initialCredit + signedAmount;

    const calc = calculateRecordAmounts(
      {
        totalCredit: initialCredit,
        availablePoints: availableForSigned,
        ourSharePercentage: 100,
        partnerSplits: partnerSplitsInput,
        sitePercentage: 0,
      },
      settings.calculationConfig
    );

    const firstPartner = calc.partnerSplits[0] || null;
    const partnerNamesSummary = calc.partnerSplits.map((s) => s.partnerName).filter(Boolean).join(', ');

    createdRecord = await Record.create({
      startDate: settlementDate,
      client: clientDoc ? clientDoc._id : null,
      clientNameSnapshot: clientDoc ? clientDoc.clientName : resolvedUsername,
      username: resolvedUsername,
      type: clientDoc?.defaultType || 'Settlement',
      accountType: clientDoc?.defaultAccountType || 'DIRECT',
      site: clientDoc?.defaultSite || 'DIRECT',
      totalCredit: calc.totalCredit,
      originalTotalCredit: remainingToApply,
      creditSettledReduction: payload.deductFromCredit !== false ? remainingToApply : 0,
      availablePoints: calc.availablePoints,
      finalPoints: calc.finalPoints,
      ourSharePercentage: 100,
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
      shareLabelSnapshot: settings.defaultShareLabel,
      calculationSnapshot: calc.calculationSnapshot,
      remark: 'SETTLE',
      settlementStatus: 'SETTLED',
      settledAmount: remainingToApply,
      paymentFormat: normalizePaymentFormat(payload.paymentFormat || 'MONEY'),
      paymentMethod: (payload.paymentMethod || '').trim(),
      handledByPartner: handledByDoc ? handledByDoc._id : null,
      handledByPartnerName: handledByDoc ? handledByDoc.partnerName : '',
      settledAt: settlementDate,
      settlementNotes: payload.notes || '',
      notes: payload.notes || 'Direct settlement entry',
    });

    const directPayout = buildSettlementPayoutSummary({
      expectedShareAmount: createdRecord.ourShareAmount,
      settlementAmount: remainingToApply,
      partnerSplits: createdRecord.partnerSplits,
      partner: createdRecord.partner,
      partnerNameSnapshot: createdRecord.partnerNameSnapshot,
      partnerSharePercentage: createdRecord.partnerSharePercentage,
      partnerShareAmount: createdRecord.partnerShareAmount,
      payTakeConvention: convention,
      settlementStatus: 'SETTLED',
    });

    await Settlement.create({
      record: createdRecord._id,
      client: createdRecord.client,
      username: createdRecord.username,
      previousStatus: 'PENDING',
      newStatus: 'SETTLED',
      settlementDate,
      recordDate,
      expectedShareAmount: createdRecord.ourShareAmount,
      settledAmount: remainingToApply,
      paymentAmount: remainingToApply,
      creditDeductedAmount: payload.deductFromCredit !== false ? remainingToApply : 0,
      direction: directPayout.direction || '',
      userGetsAmount: directPayout.userGetsAmount || 0,
      partnersTotalGetsAmount: directPayout.partnersTotalGetsAmount || 0,
      partnerPayouts: (directPayout.partnerPayouts || []).map((pp) => ({
        partner: toObjectIdOrNull(pp.partnerId),
        partnerName: pp.partnerName || '',
        sharePercentage: pp.sharePercentage || 0,
        amount: pp.amount || 0,
        role: pp.role || 'PARTNER_GETS',
      })),
      paymentFormat: normalizePaymentFormat(createdRecord.paymentFormat),
      paymentMethod: createdRecord.paymentMethod,
      handledByPartner: createdRecord.handledByPartner,
      handledByPartnerName: createdRecord.handledByPartnerName,
      notes: payload.notes || '',
    });

    await logActivity({
      action: 'DIRECT_SETTLEMENT_CREATED',
      entityType: 'Settlement',
      entityId: createdRecord._id,
      summary: `Direct settlement for "${resolvedUsername}": ${payload.direction} ${remainingToApply}`,
      newValues: createdRecord.toObject(),
    });
  }

  return {
    appliedToExistingCount: updatedRecords.length,
    createdDirectRecord: createdRecord,
  };
}

module.exports = {
  listSettlementRecords,
  computeSettlementTransition,
  updateSettlementStatus,
  createDirectSettlement,
  getSettlementHistory,
  getClientSettlementTotals,
  getSettlementOverview,
};

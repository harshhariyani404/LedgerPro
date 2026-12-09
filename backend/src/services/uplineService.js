const mongoose = require('mongoose');
const Decimal = require('decimal.js');
const Record = require('../models/Record');
const MasterData = require('../models/MasterData');
const { AppError } = require('../middleware/errorHandler');
const { getOrCreateSettings } = require('./settingsService');
const { logActivity } = require('./activityLogService');
const { applyRounding, computeUplinePayTake } = require('./calculationEngine');

/** Resolve effective Upline % & amount for a record using site MasterData or remaining %. */
function computeEffectiveRecordUpline(record, sitePercentMap, calculationConfig = {}) {
  const roundingMode = calculationConfig.roundingMode || 'HALF_UP';
  const decimalPlaces =
    typeof calculationConfig.decimalPlaces === 'number' ? calculationConfig.decimalPlaces : 2;
  const siteKey = String(record.site || '').trim().toLowerCase();
  const configuredSitePct = sitePercentMap.has(siteKey) ? sitePercentMap.get(siteKey) : null;

  const hasSavedUplinePct =
    record.uplinePercentage !== undefined &&
    record.uplinePercentage !== null &&
    Number(record.uplinePercentage) > 0;

  let pct;
  if (hasSavedUplinePct) {
    pct = Number(record.uplinePercentage);
  } else if (configuredSitePct !== null && configuredSitePct !== undefined) {
    pct = Number(configuredSitePct);
  } else {
    pct = Math.max(0, 100 - Number(record.ourSharePercentage ?? 100));
  }

  const amount =
    hasSavedUplinePct && record.uplineAmount !== undefined && record.uplineAmount !== null
      ? Number(record.uplineAmount)
      : applyRounding(
          new Decimal(record.finalPoints || 0).times(pct).dividedBy(100),
          roundingMode,
          decimalPlaces
        ).toNumber();

  return { uplinePercentage: pct, uplineAmount: amount };
}

async function getUplineOverview({ startDate, endDate, site, status } = {}) {
  const match = { isDeleted: false, settlementStatus: { $ne: 'CANCELLED' } };
  if (startDate || endDate) {
    match.startDate = {};
    if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      match.startDate.$gte = s;
    }
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      match.startDate.$lte = e;
    }
  }
  if (site) match.site = site;
  if (status === 'PENDING' || status === 'SETTLED') {
    match.uplineSettlementStatus = status;
  }

  const [settings, sites, records] = await Promise.all([
    getOrCreateSettings(),
    MasterData.find({ category: 'SITE' }).sort({ sortOrder: 1, label: 1 }).lean(),
    Record.find(match).sort({ startDate: -1, createdAt: -1 }).limit(300).lean(),
  ]);

  const calcConfig = settings?.calculationConfig || {};
  const convention = calcConfig.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const sitePercentMap = new Map();
  for (const s of sites) {
    if (s.label && s.percentage !== null && s.percentage !== undefined) {
      sitePercentMap.set(String(s.label).trim().toLowerCase(), Number(s.percentage));
    }
  }

  const siteMap = new Map();
  for (const s of sites) {
    if (s.percentage !== null && s.percentage !== undefined) {
      siteMap.set(s.label, {
        site: s.label,
        configuredPercentage: Number(s.percentage),
        recordCount: 0,
        totalFinalPoints: 0,
        totalUplineAmount: 0,
        settledAmount: 0,
        toPayUpline: 0,
        toReceiveFromUpline: 0,
      });
    }
  }

  let totalUplineAmount = 0;
  let totalSettledUpline = 0;
  let totalToPayUpline = 0;
  let totalToReceiveFromUpline = 0;
  const enrichedRecords = [];

  for (const r of records) {
    const { uplinePercentage, uplineAmount } = computeEffectiveRecordUpline(
      r,
      sitePercentMap,
      calcConfig
    );
    const pt = computeUplinePayTake(
      uplineAmount,
      convention,
      r.uplineSettlementStatus || 'PENDING',
      r.uplineSettledAmount || 0
    );
    const settledAmt =
      r.uplineSettlementStatus === 'SETTLED'
        ? Math.abs(r.uplineSettledAmount || uplineAmount)
        : Math.abs(r.uplineSettledAmount || 0);

    totalUplineAmount += uplineAmount;
    totalSettledUpline += settledAmt;
    if (pt.direction === 'PAY_TO_UPLINE') totalToPayUpline += pt.amount;
    if (pt.direction === 'RECEIVE_FROM_UPLINE') totalToReceiveFromUpline += pt.amount;

    const siteKey = r.site || 'Unspecified';
    if (!siteMap.has(siteKey)) {
      siteMap.set(siteKey, {
        site: siteKey,
        configuredPercentage: sitePercentMap.get(siteKey.toLowerCase()) ?? uplinePercentage,
        recordCount: 0,
        totalFinalPoints: 0,
        totalUplineAmount: 0,
        settledAmount: 0,
        toPayUpline: 0,
        toReceiveFromUpline: 0,
      });
    }
    const sb = siteMap.get(siteKey);
    sb.recordCount += 1;
    sb.totalFinalPoints += Number(r.finalPoints || 0);
    sb.totalUplineAmount += uplineAmount;
    sb.settledAmount += settledAmt;
    if (pt.direction === 'PAY_TO_UPLINE') sb.toPayUpline += pt.amount;
    if (pt.direction === 'RECEIVE_FROM_UPLINE') sb.toReceiveFromUpline += pt.amount;

    enrichedRecords.push({
      ...r,
      effectiveUplinePercentage: uplinePercentage,
      effectiveUplineAmount: uplineAmount,
      uplinePayTake: pt,
    });
  }

  const siteBreakdown = Array.from(siteMap.values()).map((sb) => {
    const net = sb.toPayUpline - sb.toReceiveFromUpline;
    return {
      ...sb,
      netDirection: Math.abs(net) < 0.0001 ? 'SETTLED' : net > 0 ? 'PAY_TO_UPLINE' : 'RECEIVE_FROM_UPLINE',
      netAmount: Math.abs(net),
    };
  });

  const netAll = totalToPayUpline - totalToReceiveFromUpline;

  return {
    totals: {
      totalRecords: enrichedRecords.length,
      totalUplineAmount: new Decimal(totalUplineAmount).toDecimalPlaces(2).toNumber(),
      totalSettledUpline: new Decimal(totalSettledUpline).toDecimalPlaces(2).toNumber(),
      totalToPayUpline: new Decimal(totalToPayUpline).toDecimalPlaces(2).toNumber(),
      totalToReceiveFromUpline: new Decimal(totalToReceiveFromUpline).toDecimalPlaces(2).toNumber(),
      netDirection: Math.abs(netAll) < 0.0001 ? 'SETTLED' : netAll > 0 ? 'PAY_TO_UPLINE' : 'RECEIVE_FROM_UPLINE',
      netAmount: new Decimal(Math.abs(netAll)).toDecimalPlaces(2).toNumber(),
    },
    siteBreakdown,
    records: enrichedRecords,
  };
}

async function updateUplineSettlement(recordId, { status, settledAmount }) {
  if (!mongoose.isValidObjectId(recordId)) {
    throw new AppError('Invalid record ID.', 400);
  }
  const [settings, record, sites] = await Promise.all([
    getOrCreateSettings(),
    Record.findOne({ _id: recordId, isDeleted: false }),
    MasterData.find({ category: 'SITE' }).lean(),
  ]);
  if (!record) {
    throw new AppError('Record not found.', 404);
  }

  const sitePercentMap = new Map();
  for (const s of sites) {
    if (s.label && s.percentage !== null && s.percentage !== undefined) {
      sitePercentMap.set(String(s.label).trim().toLowerCase(), Number(s.percentage));
    }
  }
  const { uplinePercentage, uplineAmount } = computeEffectiveRecordUpline(
    record,
    sitePercentMap,
    settings?.calculationConfig || {}
  );

  record.uplinePercentage = uplinePercentage;
  record.uplineAmount = uplineAmount;
  record.uplineSettlementStatus = status;
  if (status === 'SETTLED') {
    record.uplineSettledAmount =
      settledAmount !== undefined ? Math.abs(Number(settledAmount)) : Math.abs(uplineAmount);
    record.uplineSettledAt = new Date();
  } else {
    record.uplineSettledAmount = settledAmount !== undefined ? Math.abs(Number(settledAmount)) : 0;
    record.uplineSettledAt = null;
  }
  await record.save();

  await logActivity({
    action: 'UPLINE_SETTLEMENT_UPDATED',
    entityType: 'Record',
    entityId: record._id,
    summary: `Updated Upline settlement for "${record.username}" (${record.site}): ${status} (${record.uplineSettledAmount})`,
  });

  return record;
}

module.exports = {
  computeEffectiveRecordUpline,
  getUplineOverview,
  updateUplineSettlement,
};

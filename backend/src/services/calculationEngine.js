const Decimal = require('decimal.js');
const { AppError } = require('../middleware/errorHandler');

const ROUNDING_MAP = {
  HALF_UP: Decimal.ROUND_HALF_UP,
  FLOOR: Decimal.ROUND_FLOOR,
  CEIL: Decimal.ROUND_CEIL,
};

function applyRounding(decimalValue, roundingMode = 'HALF_UP', decimalPlaces = 2) {
  if (roundingMode === 'NONE') {
    return decimalValue.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  }
  const mode = ROUNDING_MAP[roundingMode] ?? Decimal.ROUND_HALF_UP;
  return decimalValue.toDecimalPlaces(decimalPlaces, mode);
}

function computeAmountPayTake(signedAmount, payTakeConvention = 'POSITIVE_PAY_TO_CLIENT', settlementStatus = 'PENDING') {
  if (settlementStatus === 'CANCELLED' || settlementStatus === 'SETTLED') {
    return { direction: 'SETTLED', amount: 0, signedRemaining: 0 };
  }
  const num = Number(signedAmount || 0);
  if (Math.abs(num) < 0.0001) {
    return { direction: 'SETTLED', amount: 0, signedRemaining: 0 };
  }
  const isPositive = num > 0;
  let direction;
  if (payTakeConvention === 'POSITIVE_TAKE_FROM_CLIENT') {
    direction = isPositive ? 'TAKE_FROM_CLIENT' : 'PAY_TO_CLIENT';
  } else {
    direction = isPositive ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT';
  }
  return {
    direction,
    amount: Math.abs(num),
    signedRemaining: num,
  };
}

function computeUplinePayTake(
  uplineAmount,
  payTakeConvention = 'POSITIVE_PAY_TO_CLIENT',
  uplineSettlementStatus = 'PENDING',
  uplineSettledAmount = 0
) {
  if (uplineSettlementStatus === 'SETTLED') {
    return { direction: 'SETTLED', amount: 0, remainingAmount: 0 };
  }
  const expected = Number(uplineAmount || 0);
  const absExpected = Math.abs(expected);
  const settled = Math.abs(Number(uplineSettledAmount || 0));
  const remainingAbs = Math.max(
    0,
    new Decimal(absExpected).minus(settled).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()
  );
  if (remainingAbs < 0.0001) {
    return { direction: 'SETTLED', amount: 0, remainingAmount: 0 };
  }
  const isPositive = expected > 0;
  // Inverse of client direction: when client wins & we pay client, upline owes us; when client loses, we pay upline.
  const direction =
    payTakeConvention === 'POSITIVE_TAKE_FROM_CLIENT'
      ? isPositive
        ? 'PAY_TO_UPLINE'
        : 'RECEIVE_FROM_UPLINE'
      : isPositive
      ? 'RECEIVE_FROM_UPLINE'
      : 'PAY_TO_UPLINE';

  return {
    direction,
    amount: remainingAbs,
    remainingAmount: remainingAbs,
  };
}

function calculateRecordValues(
  {
    isDirectDeposit = false,
    totalCredit,
    availablePoints,
    deposit = 0,
    withdraw = 0,
    ourSharePercentage,
    partnerSharePercentage = 0,
    partnerSplits = [],
    sitePercentage = null,
  },
  calculationConfig = {}
) {
  const formula = calculationConfig.finalPointsFormula || 'AVAILABLE_MINUS_CREDIT';
  const roundingMode = calculationConfig.roundingMode || 'HALF_UP';
  const decimalPlaces =
    typeof calculationConfig.decimalPlaces === 'number' ? calculationConfig.decimalPlaces : 2;
  const allowNegativeFinalPoints =
    calculationConfig.allowNegativeFinalPoints !== undefined
      ? Boolean(calculationConfig.allowNegativeFinalPoints)
      : true;
  const partnerShareBase = calculationConfig.partnerShareBase || 'OUR_SHARE_AMOUNT';
  const payTakeConvention = calculationConfig.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';

  let creditDec;
  let availableDec;
  let depositDec;
  let withdrawDec;
  let sharePctDec;
  try {
    creditDec = isDirectDeposit ? new Decimal(0) : new Decimal(totalCredit ?? 0);
    availableDec = new Decimal(availablePoints ?? 0);
    depositDec = new Decimal(deposit ?? 0);
    withdrawDec = new Decimal(withdraw ?? 0);
    sharePctDec = new Decimal(ourSharePercentage ?? 100);
  } catch {
    throw new AppError('Invalid numeric values supplied to calculation engine.', 400);
  }

  if (
    !creditDec.isFinite() ||
    !availableDec.isFinite() ||
    !depositDec.isFinite() ||
    !withdrawDec.isFinite() ||
    !sharePctDec.isFinite()
  ) {
    throw new AppError('Calculation inputs must be finite numbers.', 400);
  }

  if (sharePctDec.lt(0) || sharePctDec.gt(100)) {
    throw new AppError('Our Share Percentage must be between 0 and 100.', 400);
  }

  const effectiveAvailableDec = isDirectDeposit
    ? availableDec.plus(withdrawDec)
    : availableDec.plus(depositDec).plus(withdrawDec);
  const rawFinalDec =
    formula === 'CREDIT_MINUS_AVAILABLE'
      ? creditDec.minus(effectiveAvailableDec)
      : effectiveAvailableDec.minus(creditDec);

  if (!allowNegativeFinalPoints && rawFinalDec.lt(0)) {
    throw new AppError(
      'Negative Final Points are currently disallowed by Calculation Settings.',
      400
    );
  }

  const finalPointsDec = applyRounding(rawFinalDec, roundingMode, decimalPlaces);
  const rawShareAmountDec = finalPointsDec.times(sharePctDec).dividedBy(100);
  const shareAmountDec = applyRounding(rawShareAmountDec, roundingMode, decimalPlaces);
  const partnerBaseDec = partnerShareBase === 'FINAL_POINTS' ? finalPointsDec : shareAmountDec;

  const computedSplits = [];
  let totalPartnerPctDec = new Decimal(0);
  let totalPartnerAmtDec = new Decimal(0);

  if (Array.isArray(partnerSplits) && partnerSplits.length > 0) {
    for (const entry of partnerSplits) {
      let pctDec;
      try {
        pctDec = new Decimal(entry.sharePercentage ?? 0);
      } catch {
        throw new AppError('Invalid partner share percentage.', 400);
      }
      if (!pctDec.isFinite() || pctDec.lt(0) || pctDec.gt(100)) {
        throw new AppError('Each partner share percentage must be between 0 and 100.', 400);
      }
      totalPartnerPctDec = totalPartnerPctDec.plus(pctDec);
      const amtDec = applyRounding(
        partnerBaseDec.times(pctDec).dividedBy(100),
        roundingMode,
        decimalPlaces
      );
      totalPartnerAmtDec = totalPartnerAmtDec.plus(amtDec);
      const shareAmount = amtDec.toNumber();
      computedSplits.push({
        partnerId: entry.partnerId || entry.partner || null,
        partnerName: entry.partnerName || entry.partnerNameSnapshot || '',
        sharePercentage: pctDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
        shareAmount,
        payTake: computeAmountPayTake(shareAmount, payTakeConvention),
      });
    }
    if (totalPartnerPctDec.gt(100)) {
      throw new AppError('Combined partner share percentages cannot exceed 100%.', 400);
    }
  } else {
    let singlePctDec;
    try {
      singlePctDec = new Decimal(partnerSharePercentage ?? 0);
    } catch {
      throw new AppError('Invalid partner share percentage.', 400);
    }
    if (!singlePctDec.isFinite() || singlePctDec.lt(0) || singlePctDec.gt(100)) {
      throw new AppError('Partner Share Percentage must be between 0 and 100.', 400);
    }
    totalPartnerPctDec = singlePctDec;
    totalPartnerAmtDec = applyRounding(
      partnerBaseDec.times(singlePctDec).dividedBy(100),
      roundingMode,
      decimalPlaces
    );
  }

  const netShareDec = applyRounding(
    shareAmountDec.minus(totalPartnerAmtDec),
    roundingMode,
    decimalPlaces
  );

  const normalizedCredit = applyRounding(creditDec, roundingMode, decimalPlaces).toNumber();
  const normalizedAvailable = applyRounding(availableDec, roundingMode, decimalPlaces).toNumber();
  const normalizedSharePct = sharePctDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
  const normalizedPartnerPct = totalPartnerPctDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
  const finalPoints = finalPointsDec.toNumber();
  const ourShareAmount = shareAmountDec.toNumber();
  const partnerShareAmount = applyRounding(totalPartnerAmtDec, roundingMode, decimalPlaces).toNumber();
  const netShareAmount = netShareDec.toNumber();

  return {
    totalCredit: normalizedCredit,
    availablePoints: normalizedAvailable,
    finalPoints,
    ourSharePercentage: normalizedSharePct,
    ourShareAmount,
    partnerSharePercentage: normalizedPartnerPct,
    partnerShareAmount,
    partnerSplits: computedSplits,
    netShareAmount,
    uplinePercentage: 0,
    uplineAmount: 0,
    uplinePayTake: { direction: 'SETTLED', amount: 0, remainingAmount: 0 },
    calculationSnapshot: {
      formula,
      roundingMode,
      decimalPlaces,
      totalCredit: normalizedCredit,
      availablePoints: normalizedAvailable,
      finalPoints,
      ourSharePercentage: normalizedSharePct,
      ourShareAmount,
      partnerSharePercentage: normalizedPartnerPct,
      partnerShareAmount,
      netShareAmount,
      calculatedAt: new Date(),
    },
  };
}

function computeRemainingRatio(record) {
  if (!record || record.settlementStatus === 'CANCELLED') return 0;
  const absExpected = Math.abs(Number(record.ourShareAmount || 0));
  const settled = Math.abs(Number(record.settledAmount || 0));
  if (record.settlementStatus === 'SETTLED' && settled < 0.0001) return 0;
  if (absExpected < 0.0001) return 0;
  return Math.max(0, Math.min(1, new Decimal(absExpected).minus(settled).dividedBy(absExpected).toNumber()));
}

function computeRecordPayTake(record, payTakeConvention = 'POSITIVE_PAY_TO_CLIENT') {
  if (!record || record.settlementStatus === 'CANCELLED') {
    return { direction: 'SETTLED', amount: 0, signedRemaining: 0 };
  }
  const expected = Number(record.ourShareAmount || 0);
  const settled = Math.abs(Number(record.settledAmount || 0));
  const absExpected = Math.abs(expected);
  if (record.settlementStatus === 'SETTLED' && settled < 0.0001) {
    return { direction: 'SETTLED', amount: 0, signedRemaining: 0 };
  }
  const remainingAbs = Math.max(
    0,
    new Decimal(absExpected).minus(settled).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()
  );
  if (remainingAbs < 0.0001) {
    return { direction: 'SETTLED', amount: 0, signedRemaining: 0 };
  }

  const sign = expected >= 0 ? 1 : -1;
  const signedRemaining = sign * remainingAbs;
  return computeAmountPayTake(signedRemaining, payTakeConvention, 'PENDING');
}

function computeEqualPartnerSplitPercentages(count, totalPercentage = 100) {
  const n = Number(count);
  if (!Number.isInteger(n) || n <= 0) return [];
  const totalDec = new Decimal(totalPercentage);
  const baseDec = totalDec.dividedBy(n).toDecimalPlaces(2, Decimal.ROUND_FLOOR);
  const result = Array.from({ length: n }, () => baseDec.toNumber());
  const allocated = baseDec.times(n);
  const remainder = totalDec.minus(allocated).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  result[n - 1] = new Decimal(result[n - 1]).plus(remainder).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
  return result;
}

function computeRecordPartnerTransfers({
  partnerSplits = [],
  handledByPartner = null,
  handledByPartnerName = '',
  direction = null,
} = {}) {
  const handlerId = handledByPartner?._id
    ? String(handledByPartner._id)
    : handledByPartner
    ? String(handledByPartner)
    : '';
  if (!handlerId || !direction || !Array.isArray(partnerSplits) || partnerSplits.length < 2) {
    return [];
  }
  const handlerSplit = partnerSplits.find(
    (sp) => String(sp.partnerId || sp.partner?._id || sp.partner || '') === handlerId
  );
  const resolvedHandlerName =
    handledByPartnerName ||
    handlerSplit?.partnerName ||
    handlerSplit?.partnerNameSnapshot ||
    'Partner';

  const transfers = [];
  for (const sp of partnerSplits) {
    const pid = String(sp.partnerId || sp.partner?._id || sp.partner || '');
    if (!pid || pid === handlerId) continue;
    const pname = sp.partnerName || sp.partnerNameSnapshot || sp.partner?.partnerName || 'Partner';
    const amt = Number(
      Math.abs(
        sp.amount !== undefined ? sp.amount : sp.remainingShareAmount !== undefined ? sp.remainingShareAmount : sp.shareAmount || 0
      ).toFixed(2)
    );
    if (amt < 0.01) continue;

    if (direction === 'TAKE_FROM_CLIENT') {
      transfers.push({
        fromPartnerId: handlerId,
        fromPartnerName: resolvedHandlerName,
        toPartnerId: pid,
        toPartnerName: pname,
        amount: amt,
      });
    } else if (direction === 'PAY_TO_CLIENT') {
      transfers.push({
        fromPartnerId: pid,
        fromPartnerName: pname,
        toPartnerId: handlerId,
        toPartnerName: resolvedHandlerName,
        amount: amt,
      });
    }
  }
  return transfers;
}

function computeInterPartnerTransfers(
  records,
  targetPartnerId,
  payTakeConvention = 'POSITIVE_PAY_TO_CLIENT',
  partnerTransfers = [],
  settlements = []
) {
  const targetId = String(targetPartnerId);
  const map = new Map();

  const ensureBucket = (otherId, otherName = 'Partner') => {
    if (!map.has(otherId)) {
      map.set(otherId, {
        partnerId: otherId,
        partnerName: otherName,
        sharedRecords: 0,
        thisPartnerShareTotal: 0,
        otherPartnerShareTotal: 0,
        toPayPartner: 0,
        toReceiveFromPartner: 0,
        transferredToPartner: 0,
        transferredFromPartner: 0,
      });
    }
    return map.get(otherId);
  };

  // Inter-partner payables are counted ONLY after settlement (from persisted Settlement history + PartnerTransfers),
  // never from unsettled PENDING/HOLD records.
  for (const s of settlements || []) {
    if (!s || s.newStatus === 'CANCELLED') continue;
    const handlerId = s.handledByPartner ? String(s.handledByPartner?._id || s.handledByPartner) : null;
    const payouts = Array.isArray(s.partnerPayouts) ? s.partnerPayouts : [];
    if (!handlerId || payouts.length < 2 || !s.direction) continue;

    const targetPayout = payouts.find((pp) => String(pp.partner?._id || pp.partner || '') === targetId);
    if (!targetPayout) continue;

    for (const other of payouts) {
      const otherId = String(other.partner?._id || other.partner || '');
      if (!otherId || otherId === targetId) continue;

      const bucket = ensureBucket(otherId, other.partnerName || 'Partner');
      bucket.sharedRecords += 1;
      if (handlerId === targetId) {
        if (s.direction === 'TAKE_FROM_CLIENT') bucket.toPayPartner += Number(other.amount || 0);
        if (s.direction === 'PAY_TO_CLIENT') bucket.toReceiveFromPartner += Number(other.amount || 0);
      } else if (handlerId === otherId) {
        if (s.direction === 'TAKE_FROM_CLIENT') bucket.toReceiveFromPartner += Number(targetPayout.amount || 0);
        if (s.direction === 'PAY_TO_CLIENT') bucket.toPayPartner += Number(targetPayout.amount || 0);
      }
    }
  }

  for (const t of partnerTransfers || []) {
    if (!t || t.isDeleted) continue;
    const fromId = String(t.fromPartner?._id || t.fromPartner || '');
    const toId = String(t.toPartner?._id || t.toPartner || '');
    const amt = Number(t.amount || 0);
    if (!fromId || !toId || amt <= 0) continue;

    if (fromId === targetId) {
      const bucket = ensureBucket(toId, t.toPartnerName || t.toPartner?.partnerName || 'Partner');
      bucket.transferredToPartner += amt;
    } else if (toId === targetId) {
      const bucket = ensureBucket(fromId, t.fromPartnerName || t.fromPartner?.partnerName || 'Partner');
      bucket.transferredFromPartner += amt;
    }
  }

  return Array.from(map.values()).map((b) => {
    const grossPay = new Decimal(b.toPayPartner).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
    const grossReceive = new Decimal(b.toReceiveFromPartner).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
    // Net positive => target owes other; negative => other owes target
    const netDec = new Decimal(grossPay)
      .minus(grossReceive)
      .minus(b.transferredToPartner)
      .plus(b.transferredFromPartner)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const net = netDec.toNumber();
    return {
      ...b,
      grossToPayPartner: grossPay,
      grossToReceiveFromPartner: grossReceive,
      toPayPartner: net > 0 ? net : 0,
      toReceiveFromPartner: net < 0 ? Math.abs(net) : 0,
      transferredToPartner: new Decimal(b.transferredToPartner).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      transferredFromPartner: new Decimal(b.transferredFromPartner).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      netDirection: Math.abs(net) < 0.0001 ? 'SETTLED' : net > 0 ? 'PAY_TO_PARTNER' : 'RECEIVE_FROM_PARTNER',
      netAmount: Math.abs(net),
    };
  });
}

function buildSettlementPayoutSummary({
  expectedShareAmount = 0,
  settlementAmount = 0,
  partnerSplits = [],
  partner = null,
  partnerNameSnapshot = '',
  partnerSharePercentage = 0,
  partnerShareAmount = 0,
  handledByPartner = null,
  handledByPartnerName = '',
  payTakeConvention = 'POSITIVE_PAY_TO_CLIENT',
  settlementStatus = 'PENDING',
} = {}) {
  const expected = Number(expectedShareAmount || 0);
  const absExpected = Math.abs(expected);
  const settledAbs = Math.abs(Number(settlementAmount || 0));

  if (settlementStatus === 'CANCELLED' || settledAbs < 0.0001 || absExpected < 0.0001) {
    return {
      direction: null,
      settledAmount: 0,
      userGetsAmount: 0,
      partnersTotalGetsAmount: 0,
      partnersTotalPaysAmount: 0,
      companyGetsAmount: 0,
      companyPaysAmount: 0,
      partnerPayouts: [],
    };
  }

  const basePt = computeAmountPayTake(expected, payTakeConvention, 'PENDING');
  const direction = basePt.direction === 'SETTLED' ? null : basePt.direction;
  if (!direction) {
    return {
      direction: null,
      settledAmount: 0,
      userGetsAmount: 0,
      partnersTotalGetsAmount: 0,
      partnersTotalPaysAmount: 0,
      companyGetsAmount: 0,
      companyPaysAmount: 0,
      partnerPayouts: [],
    };
  }

  const ratio = new Decimal(settledAbs).dividedBy(absExpected).toNumber();
  const splits =
    Array.isArray(partnerSplits) && partnerSplits.length > 0
      ? partnerSplits
      : partner || partnerNameSnapshot
      ? [
          {
            partner,
            partnerNameSnapshot: partnerNameSnapshot || 'Partner',
            sharePercentage: partnerSharePercentage || 0,
            shareAmount: partnerShareAmount || 0,
          },
        ]
      : [];

  const partnerPayouts = [];
  let partnersTotal = new Decimal(0);
  for (const sp of splits) {
    const pid = sp.partner?._id ? String(sp.partner._id) : sp.partner ? String(sp.partner) : null;
    const pname = sp.partner?.partnerName || sp.partnerNameSnapshot || sp.partnerName || 'Partner';
    const pct = Number(sp.sharePercentage || 0);
    const splitAbs = Math.abs(Number(sp.shareAmount || 0));
    const amtDec = new Decimal(splitAbs).times(ratio).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    partnersTotal = partnersTotal.plus(amtDec);
    partnerPayouts.push({
      partnerId: pid,
      partnerName: pname,
      sharePercentage: pct,
      amount: amtDec.toNumber(),
      role: direction === 'TAKE_FROM_CLIENT' ? 'PARTNER_GETS' : 'PARTNER_PAYS',
    });
  }

  const partnersTotalNum = partnersTotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
  const companyAmt = Math.max(
    0,
    new Decimal(settledAbs).minus(partnersTotalNum).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()
  );

  return {
    direction,
    settledAmount: Number(settledAbs.toFixed(2)),
    userGetsAmount: direction === 'PAY_TO_CLIENT' ? Number(settledAbs.toFixed(2)) : 0,
    partnersTotalGetsAmount: direction === 'TAKE_FROM_CLIENT' ? partnersTotalNum : 0,
    partnersTotalPaysAmount: direction === 'PAY_TO_CLIENT' ? partnersTotalNum : 0,
    companyGetsAmount: direction === 'TAKE_FROM_CLIENT' ? companyAmt : 0,
    companyPaysAmount: direction === 'PAY_TO_CLIENT' ? companyAmt : 0,
    partnerPayouts,
    interPartnerTransfers: computeRecordPartnerTransfers({
      partnerSplits: partnerPayouts,
      handledByPartner,
      handledByPartnerName,
      direction,
    }),
  };
}

function mapRemarkToSettlementStatus(remark = '') {
  const upper = String(remark).trim().toUpperCase();
  if (upper === 'SETTLE' || upper === 'SETTLED') return 'SETTLED';
  if (upper === 'HOLD') return 'HOLD';
  if (upper === 'CANCELLED' || upper === 'CANCELED') return 'CANCELLED';
  return 'PENDING';
}

module.exports = {
  calculateRecordValues,
  calculateRecordAmounts: calculateRecordValues,
  computeRecordPayTake,
  computeAmountPayTake,
  computeRemainingRatio,
  computeUplinePayTake,
  computeEqualPartnerSplitPercentages,
  computeInterPartnerTransfers,
  computeRecordPartnerTransfers,
  buildSettlementPayoutSummary,
  mapRemarkToSettlementStatus,
  applyRounding,
};

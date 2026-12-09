const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculateRecordAmounts,
  computeRecordPayTake,
  computeUplinePayTake,
  computeEqualPartnerSplitPercentages,
  computeInterPartnerTransfers,
} = require('../src/services/calculationEngine');
const { computeSettlementTransition } = require('../src/services/settlementService');
const { stripDangerousKeys } = require('../src/middleware/validate');

test('Calculation Engine: standard positive scenario (100% share)', () => {
  const result = calculateRecordAmounts({
    totalCredit: 300000,
    availablePoints: 404500,
    ourSharePercentage: 100,
  });

  assert.equal(result.finalPoints, 104500);
  assert.equal(result.ourShareAmount, 104500);
  assert.equal(result.calculationSnapshot.formula, 'AVAILABLE_MINUS_CREDIT');
});

test('Calculation Engine: 50% share scenario', () => {
  const result = calculateRecordAmounts({
    totalCredit: 300000,
    availablePoints: 404500,
    ourSharePercentage: 50,
  });

  assert.equal(result.finalPoints, 104500);
  assert.equal(result.ourShareAmount, 52250);
});

test('Calculation Engine: negative final points supported accurately', () => {
  const result = calculateRecordAmounts({
    totalCredit: 500000,
    availablePoints: 350000,
    ourSharePercentage: 40,
  });

  assert.equal(result.finalPoints, -150000);
  assert.equal(result.ourShareAmount, -60000);
});

test('Calculation Engine: rejects negative final points when allowNegativeFinalPoints is false', () => {
  assert.throws(
    () =>
      calculateRecordAmounts(
        {
          totalCredit: 500000,
          availablePoints: 350000,
          ourSharePercentage: 50,
        },
        { allowNegativeFinalPoints: false }
      ),
    /Negative Final Points are currently disallowed/
  );
});

test('Calculation Engine: avoids floating-point precision drift', () => {
  const result = calculateRecordAmounts({
    totalCredit: 100.1,
    availablePoints: 100.3,
    ourSharePercentage: 33.33,
  });

  assert.equal(result.finalPoints, 0.2);
  assert.equal(result.ourShareAmount, 0.07);
});

test('Calculation Engine: supports CREDIT_MINUS_AVAILABLE formula override', () => {
  const result = calculateRecordAmounts(
    {
      totalCredit: 300000,
      availablePoints: 200000,
      ourSharePercentage: 25,
    },
    { finalPointsFormula: 'CREDIT_MINUS_AVAILABLE' }
  );

  assert.equal(result.finalPoints, 100000);
  assert.equal(result.ourShareAmount, 25000);
});

test('Calculation Engine: rejects invalid share percentage', () => {
  assert.throws(
    () =>
      calculateRecordAmounts({
        totalCredit: 1000,
        availablePoints: 2000,
        ourSharePercentage: 120,
      }),
    /between 0 and 100/
  );
});

test('Security Sanitizer: strips MongoDB $ and dotted keys recursively', () => {
  const dirty = {
    username: 'admin',
    $where: 'malicious()',
    nested: {
      $ne: null,
      'a.b': 1,
      safe: 'ok',
    },
  };
  const clean = stripDangerousKeys(dirty);
  assert.deepEqual(clean, {
    username: 'admin',
    nested: { safe: 'ok' },
  });
});

test('Calculation Engine: computes partner share and net company share', () => {
  const result = calculateRecordAmounts({
    totalCredit: 300000,
    availablePoints: 404500,
    ourSharePercentage: 50,
    partnerSharePercentage: 20,
  });

  assert.equal(result.finalPoints, 104500);
  assert.equal(result.ourShareAmount, 52250);
  assert.equal(result.partnerShareAmount, 10450);
  assert.equal(result.netShareAmount, 41800);
});

test('Pay/Take Engine: accurately identifies PAY_TO_CLIENT, TAKE_FROM_CLIENT, and SETTLED', () => {
  const payRec = computeRecordPayTake(
    { ourShareAmount: 50000, settledAmount: 0, settlementStatus: 'PENDING' },
    'POSITIVE_PAY_TO_CLIENT'
  );
  assert.equal(payRec.direction, 'PAY_TO_CLIENT');
  assert.equal(payRec.amount, 50000);

  const takeRec = computeRecordPayTake(
    { ourShareAmount: -30000, settledAmount: 10000, settlementStatus: 'PENDING' },
    'POSITIVE_PAY_TO_CLIENT'
  );
  assert.equal(takeRec.direction, 'TAKE_FROM_CLIENT');
  assert.equal(takeRec.amount, 20000);

  const settledRec = computeRecordPayTake(
    { ourShareAmount: 50000, settledAmount: 50000, settlementStatus: 'SETTLED' },
    'POSITIVE_PAY_TO_CLIENT'
  );
  assert.equal(settledRec.direction, 'SETTLED');
  assert.equal(settledRec.amount, 0);
});

test('Calculation Engine: splits across multiple partners with individual Pay/Take direction', () => {
  const result = calculateRecordAmounts({
    totalCredit: 300000,
    availablePoints: 200000,
    ourSharePercentage: 100,
    partnerSplits: [
      { partnerId: 'p1', partnerName: 'Partner A', sharePercentage: 25 },
      { partnerId: 'p2', partnerName: 'Partner B', sharePercentage: 15 },
    ],
  });

  assert.equal(result.finalPoints, -100000);
  assert.equal(result.ourShareAmount, -100000);
  assert.equal(result.partnerSharePercentage, 40);
  assert.equal(result.partnerShareAmount, -40000);
  assert.equal(result.netShareAmount, -60000);
  assert.equal(result.partnerSplits.length, 2);
  assert.equal(result.partnerSplits[0].shareAmount, -25000);
  assert.equal(result.partnerSplits[0].payTake.direction, 'TAKE_FROM_CLIENT');
  assert.equal(result.partnerSplits[0].payTake.amount, 25000);
  assert.equal(result.partnerSplits[1].shareAmount, -15000);
  assert.equal(result.partnerSplits[1].payTake.direction, 'TAKE_FROM_CLIENT');
  assert.equal(result.partnerSplits[1].payTake.amount, 15000);
});

test('Calculation Engine: rejects combined partner percentages over 100%', () => {
  assert.throws(
    () =>
      calculateRecordAmounts({
        totalCredit: 1000,
        availablePoints: 2000,
        ourSharePercentage: 100,
        partnerSplits: [
          { partnerId: 'p1', sharePercentage: 60 },
          { partnerId: 'p2', sharePercentage: 50 },
        ],
      }),
    /cannot exceed 100%/
  );
});

test('Auto-Split: divides 100% evenly across 2, 3, and 4 partners', () => {
  assert.deepEqual(computeEqualPartnerSplitPercentages(2, 100), [50, 50]);
  assert.deepEqual(computeEqualPartnerSplitPercentages(3, 100), [33.33, 33.33, 33.34]);
  assert.deepEqual(computeEqualPartnerSplitPercentages(4, 100), [25, 25, 25, 25]);
});

test('Inter-Partner Transfers: computes exact payable and receivable between partners', () => {
  const sampleRecords = [
    {
      settlementStatus: 'PENDING',
      handledByPartner: 'pA',
      partnerSplits: [
        { partner: 'pA', partnerNameSnapshot: 'Partner A', shareAmount: -50000 },
        { partner: 'pB', partnerNameSnapshot: 'Partner B', shareAmount: -50000 },
      ],
    },
    {
      settlementStatus: 'SETTLED',
      handledByPartner: 'pB',
      partnerSplits: [
        { partner: 'pA', partnerNameSnapshot: 'Partner A', shareAmount: 20000 },
        { partner: 'pB', partnerNameSnapshot: 'Partner B', shareAmount: 20000 },
      ],
    },
  ];

  // For Partner A:
  // Record 1: A collected B's 50,000 take-from-client -> A must pay B 50,000
  // Record 2: B paid client 20,000 on A's pay-to-client share -> A must pay B 20,000
  // Total A owes B = 70,000
  const fromA = computeInterPartnerTransfers(sampleRecords, 'pA', 'POSITIVE_PAY_TO_CLIENT');
  assert.equal(fromA.length, 1);
  assert.equal(fromA[0].netDirection, 'PAY_TO_PARTNER');
  assert.equal(fromA[0].netAmount, 70000);

  // Symmetric check from Partner B's view: B receives 70,000 from A
  const fromB = computeInterPartnerTransfers(sampleRecords, 'pB', 'POSITIVE_PAY_TO_CLIENT');
  assert.equal(fromB.length, 1);
  assert.equal(fromB[0].netDirection, 'RECEIVE_FROM_PARTNER');
  assert.equal(fromB[0].netAmount, 70000);

  // Applying a partner transfer of 30,000 from A -> B reduces remaining balance to 40,000
  const afterTransferA = computeInterPartnerTransfers(sampleRecords, 'pA', 'POSITIVE_PAY_TO_CLIENT', [
    { fromPartner: 'pA', toPartner: 'pB', amount: 30000, isDeleted: false },
  ]);
  assert.equal(afterTransferA[0].netDirection, 'PAY_TO_PARTNER');
  assert.equal(afterTransferA[0].netAmount, 40000);
});

test('Settlement Transition: partial payment deducts from Pending and Total Credit, reverting restores Credit', () => {
  const rec = {
    totalCredit: 300000,
    originalTotalCredit: null,
    creditSettledReduction: 0,
    ourShareAmount: 50000,
    settledAmount: 0,
    settlementStatus: 'PENDING',
  };

  // Partial payment 20,000 with deductFromCredit = true
  const t1 = computeSettlementTransition(rec, {
    status: 'SETTLED',
    paymentAmount: 20000,
    deductFromCredit: true,
  });
  assert.equal(t1.nextStatus, 'PENDING');
  assert.equal(t1.nextSettledAmount, 20000);
  assert.equal(t1.nextTotalCredit, 280000);
  assert.equal(t1.creditDeductedNow, 20000);

  const ptAfterPartial = computeRecordPayTake(
    { ourShareAmount: 50000, settledAmount: t1.nextSettledAmount, settlementStatus: t1.nextStatus },
    'POSITIVE_PAY_TO_CLIENT'
  );
  assert.equal(ptAfterPartial.direction, 'PAY_TO_CLIENT');
  assert.equal(ptAfterPartial.amount, 30000);

  // Second payment clears remaining 30,000 -> becomes SETTLED & credit drops to 250,000
  const recAfterPartial = {
    ...rec,
    totalCredit: t1.nextTotalCredit,
    originalTotalCredit: t1.originalTotalCredit,
    creditSettledReduction: t1.nextCreditReduction,
    settledAmount: t1.nextSettledAmount,
    settlementStatus: t1.nextStatus,
  };
  const t2 = computeSettlementTransition(recAfterPartial, {
    status: 'SETTLED',
    paymentAmount: 30000,
    deductFromCredit: true,
  });
  assert.equal(t2.nextStatus, 'SETTLED');
  assert.equal(t2.nextSettledAmount, 50000);
  assert.equal(t2.nextTotalCredit, 250000);

  // Reverting settlement back to PENDING with settledAmount=0 restores full 300,000 credit
  const recSettled = {
    ...recAfterPartial,
    totalCredit: t2.nextTotalCredit,
    creditSettledReduction: t2.nextCreditReduction,
    settledAmount: t2.nextSettledAmount,
    settlementStatus: t2.nextStatus,
  };
  const tRevert = computeSettlementTransition(recSettled, {
    status: 'PENDING',
    settledAmount: 0,
  });
  assert.equal(tRevert.nextStatus, 'PENDING');
  assert.equal(tRevert.nextSettledAmount, 0);
  assert.equal(tRevert.nextTotalCredit, 300000);
});

test('Upline Calculation: uses Site % when configured or falls back to (100 - Our Share %)', () => {
  const withSitePct = calculateRecordAmounts({
    totalCredit: 300000,
    availablePoints: 400000,
    ourSharePercentage: 80,
    sitePercentage: 10,
  });
  assert.equal(withSitePct.finalPoints, 100000);
  assert.equal(withSitePct.uplinePercentage, 10);
  assert.equal(withSitePct.uplineAmount, 10000);
  assert.equal(withSitePct.uplinePayTake.direction, 'RECEIVE_FROM_UPLINE');
  assert.equal(withSitePct.uplinePayTake.amount, 10000);

  const withFallbackPct = calculateRecordAmounts({
    totalCredit: 300000,
    availablePoints: 200000,
    ourSharePercentage: 75,
    sitePercentage: null,
  });
  assert.equal(withFallbackPct.finalPoints, -100000);
  assert.equal(withFallbackPct.uplinePercentage, 25);
  assert.equal(withFallbackPct.uplineAmount, -25000);
  const ptUpline = computeUplinePayTake(withFallbackPct.uplineAmount, 'POSITIVE_PAY_TO_CLIENT', 'PENDING', 0);
  assert.equal(ptUpline.direction, 'PAY_TO_UPLINE');
  assert.equal(ptUpline.amount, 25000);
});

test('Calculation Engine: includes Withdraw in Final Points (Available + Withdraw - Credit)', () => {
  const result = calculateRecordAmounts({
    totalCredit: 1000000,
    availablePoints: 100000,
    withdraw: 100000,
    ourSharePercentage: 100,
  });
  assert.equal(result.finalPoints, -800000);
  assert.equal(result.ourShareAmount, -800000);
});

test('Calculation Engine: includes Deposit in Final Points (Available + Deposit + Withdraw - Credit)', () => {
  const result = calculateRecordAmounts({
    totalCredit: 100000,
    availablePoints: 10000,
    deposit: 10000,
    withdraw: 0,
    ourSharePercentage: 100,
  });
  assert.equal(result.finalPoints, -80000);
  assert.equal(result.ourShareAmount, -80000);
});

const mongoose = require('mongoose');
const Record = require('../models/Record');
const Client = require('../models/Client');
const Partner = require('../models/Partner');
const ActivityLog = require('../models/ActivityLog');
const Settlement = require('../models/Settlement');
const { getOrCreateSettings } = require('./settingsService');
const { computeRecordPayTake } = require('./calculationEngine');

async function getDashboardData({ startDate, endDate, clientId, site } = {}) {
  const match = { isDeleted: false };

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
  if (clientId && mongoose.isValidObjectId(clientId)) {
    match.client = new mongoose.Types.ObjectId(clientId);
  }
  if (site) {
    match.site = site;
  }

  const settings = await getOrCreateSettings();
  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';

  const [
    kpiAgg,
    totalClients,
    totalPartners,
    unsettledRecords,
    dailyPerformance,
    monthlyPerformance,
    shareDistribution,
    recentTransactions,
    recentActivities,
    settlementTotalsAgg,
  ] = await Promise.all([
    Record.aggregate([
      { $match: match },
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
          pendingSettlementAmount: {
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
          pendingSettlementCount: {
            $sum: { $cond: [{ $in: ['$settlementStatus', ['PENDING', 'HOLD']] }, 1, 0] },
          },
        },
      },
    ]),
    Client.countDocuments({ isDeleted: false, status: 'active' }),
    Partner.countDocuments({ isDeleted: false, status: 'active' }),
    Record.find({ ...match, settlementStatus: { $in: ['PENDING', 'HOLD'] } })
      .select('ourShareAmount settledAmount settlementStatus')
      .lean(),
    Record.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$startDate' } },
          totalCredit: { $sum: '$totalCredit' },
          availablePoints: { $sum: '$availablePoints' },
          finalPoints: { $sum: '$finalPoints' },
          ourShareAmount: { $sum: '$ourShareAmount' },
          settledAmount: {
            $sum: { $cond: [{ $eq: ['$settlementStatus', 'SETTLED'] }, '$settledAmount', 0] },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: -1 } },
      { $limit: 30 },
      { $sort: { _id: 1 } },
    ]),
    Record.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$startDate' } },
          totalCredit: { $sum: '$totalCredit' },
          availablePoints: { $sum: '$availablePoints' },
          finalPoints: { $sum: '$finalPoints' },
          ourShareAmount: { $sum: '$ourShareAmount' },
          settledAmount: {
            $sum: { $cond: [{ $eq: ['$settlementStatus', 'SETTLED'] }, '$settledAmount', 0] },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: -1 } },
      { $limit: 12 },
      { $sort: { _id: 1 } },
    ]),
    Record.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$site',
          shareAmount: { $sum: '$ourShareAmount' },
          finalPoints: { $sum: '$finalPoints' },
          records: { $sum: 1 },
        },
      },
      { $sort: { shareAmount: -1 } },
      { $limit: 8 },
    ]),
    Record.find(match)
      .populate('client', 'clientName username')
      .sort({ startDate: -1, createdAt: -1 })
      .limit(8)
      .lean(),
    ActivityLog.find().sort({ createdAt: -1 }).limit(10).lean(),
    Settlement.aggregate([
      { $match: { newStatus: { $ne: 'CANCELLED' }, paymentAmount: { $gt: 0 } } },
      { $group: { _id: null, totalSettledAmount: { $sum: '$paymentAmount' } } },
    ]),
  ]);

  let totalToPayClient = 0;
  let totalToTakeFromClient = 0;
  for (const r of unsettledRecords) {
    const pt = computeRecordPayTake(r, convention);
    if (pt.direction === 'PAY_TO_CLIENT') totalToPayClient += pt.amount;
    if (pt.direction === 'TAKE_FROM_CLIENT') totalToTakeFromClient += pt.amount;
  }

  const kpis = kpiAgg[0] || {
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
    pendingSettlementAmount: 0,
    pendingSettlementCount: 0,
  };

  return {
    kpis: {
      totalRecords: kpis.totalRecords,
      totalClients,
      totalPartners,
      totalCredit: kpis.totalCredit,
      totalAvailablePoints: kpis.totalAvailablePoints,
      totalDeposit: kpis.totalDeposit,
      totalWithdraw: kpis.totalWithdraw,
      totalCasinoReport: kpis.totalCasinoReport,
      totalSportReport: kpis.totalSportReport,
      totalFinalPoints: kpis.totalFinalPoints,
      totalOurShareAmount: kpis.totalOurShareAmount,
      totalPartnerShareAmount: kpis.totalPartnerShareAmount,
      totalSettledAmount: Math.max(
        kpis.totalSettledAmount || 0,
        settlementTotalsAgg[0]?.totalSettledAmount || 0
      ),
      pendingSettlementAmount: kpis.pendingSettlementAmount,
      pendingSettlementCount: kpis.pendingSettlementCount,
      totalToPayClient,
      totalToTakeFromClient,
    },
    charts: {
      dailyPerformance: dailyPerformance.map((d) => ({
        date: d._id,
        totalCredit: d.totalCredit,
        availablePoints: d.availablePoints,
        finalPoints: d.finalPoints,
        ourShareAmount: d.ourShareAmount,
        settledAmount: d.settledAmount,
        count: d.count,
      })),
      monthlyPerformance: monthlyPerformance.map((m) => ({
        month: m._id,
        totalCredit: m.totalCredit,
        availablePoints: m.availablePoints,
        finalPoints: m.finalPoints,
        ourShareAmount: m.ourShareAmount,
        settledAmount: m.settledAmount,
        count: m.count,
      })),
      shareDistribution: shareDistribution.map((s) => ({
        name: s._id || 'Unassigned',
        value: Math.abs(s.shareAmount),
        rawShareAmount: s.shareAmount,
        finalPoints: s.finalPoints,
        records: s.records,
      })),
    },
    recentTransactions,
    recentActivities,
  };
}

module.exports = {
  getDashboardData,
};

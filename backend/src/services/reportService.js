const mongoose = require('mongoose');
const Record = require('../models/Record');

function buildDateAndFilterMatch({ startDate, endDate, clientId, site, type, accountType, settlementStatus } = {}) {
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
  if (site) match.site = site;
  if (type) match.type = type;
  if (accountType) match.accountType = accountType;
  if (settlementStatus) match.settlementStatus = settlementStatus;
  return match;
}

const REPORT_TOTALS_GROUP = {
  recordCount: { $sum: 1 },
  totalCredit: { $sum: '$totalCredit' },
  totalAvailablePoints: { $sum: '$availablePoints' },
  totalDeposit: { $sum: '$deposit' },
  totalWithdraw: { $sum: '$withdraw' },
  totalCasinoReport: { $sum: '$casinoReport' },
  totalSportReport: { $sum: '$sportReport' },
  totalFinalPoints: { $sum: '$finalPoints' },
  totalShareAmount: { $sum: '$ourShareAmount' },
  totalPartnerShareAmount: { $sum: '$partnerShareAmount' },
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
};

function getGroupExpression(reportType) {
  switch (reportType) {
    case 'daily':
      return {
        groupId: { $dateToString: { format: '%Y-%m-%d', date: '$startDate' } },
        labelField: 'Date',
        sort: { _id: -1 },
      };
    case 'weekly':
      return {
        groupId: {
          $concat: [
            { $toString: { $isoWeekYear: '$startDate' } },
            '-W',
            {
              $cond: [
                { $lt: [{ $isoWeek: '$startDate' }, 10] },
                { $concat: ['0', { $toString: { $isoWeek: '$startDate' } }] },
                { $toString: { $isoWeek: '$startDate' } },
              ],
            },
          ],
        },
        labelField: 'Week',
        sort: { _id: -1 },
      };
    case 'monthly':
      return {
        groupId: { $dateToString: { format: '%Y-%m', date: '$startDate' } },
        labelField: 'Month',
        sort: { _id: -1 },
      };
    case 'client':
      return {
        groupId: '$username',
        labelField: 'Client / Username',
        sort: { totalShareAmount: -1 },
      };
    case 'site':
      return {
        groupId: '$site',
        labelField: 'Site',
        sort: { totalShareAmount: -1 },
      };
    case 'type':
      return {
        groupId: '$type',
        labelField: 'Type',
        sort: { totalShareAmount: -1 },
      };
    case 'accountType':
      return {
        groupId: '$accountType',
        labelField: 'Account Type',
        sort: { totalShareAmount: -1 },
      };
    case 'settlement':
      return {
        groupId: '$settlementStatus',
        labelField: 'Settlement Status',
        sort: { totalShareAmount: -1 },
      };
    case 'share':
      return {
        groupId: { $concat: [{ $toString: '$ourSharePercentage' }, '%'] },
        labelField: 'Share Tier',
        sort: { totalShareAmount: -1 },
      };
    case 'custom':
    default:
      return {
        groupId: { $dateToString: { format: '%Y-%m-%d', date: '$startDate' } },
        labelField: 'Date',
        sort: { _id: -1 },
      };
  }
}

async function generateReport({ reportType = 'daily', ...filters } = {}) {
  const match = buildDateAndFilterMatch(filters);
  const { groupId, labelField, sort } = getGroupExpression(reportType);

  const [rows, totalsAgg] = await Promise.all([
    Record.aggregate([
      { $match: match },
      {
        $group: {
          _id: groupId,
          ...REPORT_TOTALS_GROUP,
        },
      },
      { $sort: sort },
    ]),
    Record.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          ...REPORT_TOTALS_GROUP,
        },
      },
    ]),
  ]);

  return {
    reportType,
    labelField,
    filters,
    rows: rows.map((r) => ({
      label: r._id || 'N/A',
      recordCount: r.recordCount,
      totalCredit: r.totalCredit,
      totalAvailablePoints: r.totalAvailablePoints,
      totalDeposit: r.totalDeposit || 0,
      totalWithdraw: r.totalWithdraw || 0,
      totalCasinoReport: r.totalCasinoReport || 0,
      totalSportReport: r.totalSportReport || 0,
      totalFinalPoints: r.totalFinalPoints,
      totalShareAmount: r.totalShareAmount,
      totalPartnerShareAmount: r.totalPartnerShareAmount || 0,
      settledAmount: r.settledAmount,
      pendingAmount: r.pendingAmount,
    })),
    totals: totalsAgg[0] || {
      recordCount: 0,
      totalCredit: 0,
      totalAvailablePoints: 0,
      totalDeposit: 0,
      totalWithdraw: 0,
      totalCasinoReport: 0,
      totalSportReport: 0,
      totalFinalPoints: 0,
      totalShareAmount: 0,
      totalPartnerShareAmount: 0,
      settledAmount: 0,
      pendingAmount: 0,
    },
  };
}

module.exports = {
  generateReport,
};

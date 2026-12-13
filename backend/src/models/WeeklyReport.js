const mongoose = require('mongoose');

const weeklyClientRowSchema = new mongoose.Schema(
  {
    clientId: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', default: null },
    clientName: { type: String, default: '' },
    username: { type: String, default: '' },
    clientStatus: { type: String, default: 'active' },
    site: { type: String, default: '' },
    partnersText: { type: String, default: '' },
    recordCount: { type: Number, default: 0 },
    totalCredit: { type: Number, default: 0 },
    availablePoints: { type: Number, default: 0 },
    finalPoints: { type: Number, default: 0 },
    ourShareAmount: { type: Number, default: 0 },
    settledAmount: { type: Number, default: 0 },
    settledToUser: { type: Number, default: 0 },
    settledFromUser: { type: Number, default: 0 },
    pendingLena: { type: Number, default: 0 },
    pendingDena: { type: Number, default: 0 },
    netDirection: { type: String, default: 'SETTLED' },
    netAmount: { type: Number, default: 0 },
  },
  { _id: false }
);

const weeklyPartnerRowSchema = new mongoose.Schema(
  {
    partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Partner', default: null },
    partnerName: { type: String, default: '' },
    username: { type: String, default: '' },
    clientCount: { type: Number, default: 0 },
    recordCount: { type: Number, default: 0 },
    totalExpectedShare: { type: Number, default: 0 },
    earnedFromClients: { type: Number, default: 0 },
    paidToClients: { type: Number, default: 0 },
    netEarned: { type: Number, default: 0 },
    pendingLena: { type: Number, default: 0 },
    pendingDena: { type: Number, default: 0 },
    interPartnerLena: { type: Number, default: 0 },
    interPartnerDena: { type: Number, default: 0 },
    interPartnerNet: { type: Number, default: 0 },
  },
  { _id: false }
);

const weeklyReportSchema = new mongoose.Schema(
  {
    weekKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    weekStartDate: {
      type: Date,
      required: true,
      index: true,
    },
    weekEndDate: {
      type: Date,
      required: true,
    },
    label: {
      type: String,
      required: true,
      trim: true,
    },
    summary: {
      totalClients: { type: Number, default: 0 },
      totalPartners: { type: Number, default: 0 },
      totalRecords: { type: Number, default: 0 },
      totalCredit: { type: Number, default: 0 },
      totalAvailablePoints: { type: Number, default: 0 },
      totalFinalPoints: { type: Number, default: 0 },
      totalOurShareAmount: { type: Number, default: 0 },
      totalSettledAmount: { type: Number, default: 0 },
      settlementCount: { type: Number, default: 0 },
      totalLenaPending: { type: Number, default: 0 },
      totalDenaPending: { type: Number, default: 0 },
      totalPartnerEarned: { type: Number, default: 0 },
      totalPartnerPaid: { type: Number, default: 0 },
      totalPartnerNetEarned: { type: Number, default: 0 },
    },
    clientBreakdown: {
      type: [weeklyClientRowSchema],
      default: [],
    },
    partnerBreakdown: {
      type: [weeklyPartnerRowSchema],
      default: [],
    },
    paymentMethodBreakdown: {
      type: [
        new mongoose.Schema(
          {
            paymentFormat: { type: String, default: '' },
            paymentMethod: { type: String, default: '' },
            count: { type: Number, default: 0 },
            totalAmount: { type: Number, default: 0 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    settlements: {
      type: [
        new mongoose.Schema(
          {
            settlementDate: { type: Date, default: null },
            username: { type: String, default: '' },
            amount: { type: Number, default: 0 },
            direction: { type: String, default: '' },
            paymentFormat: { type: String, default: '' },
            paymentMethod: { type: String, default: '' },
            notes: { type: String, default: '' },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    generatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

weeklyReportSchema.index({ weekStartDate: -1 });

module.exports = mongoose.model('WeeklyReport', weeklyReportSchema);

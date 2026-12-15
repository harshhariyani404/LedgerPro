const mongoose = require('mongoose');

const calculationSnapshotSchema = new mongoose.Schema(
  {
    formula: { type: String, required: true },
    roundingMode: { type: String, required: true },
    decimalPlaces: { type: Number, required: true },
    totalCredit: { type: Number, required: true },
    availablePoints: { type: Number, required: true },
    finalPoints: { type: Number, required: true },
    ourSharePercentage: { type: Number, required: true },
    ourShareAmount: { type: Number, required: true },
    partnerSharePercentage: { type: Number, default: 0 },
    partnerShareAmount: { type: Number, default: 0 },
    netShareAmount: { type: Number, default: 0 },
    calculatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const recordSchema = new mongoose.Schema(
  {
    startDate: {
      type: Date,
      required: true,
      index: true,
    },
    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      default: null,
      index: true,
    },
    clientNameSnapshot: {
      type: String,
      default: '',
      trim: true,
    },
    username: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      index: true,
    },
    type: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      index: true,
    },
    accountType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      index: true,
    },
    site: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      index: true,
    },
    totalCredit: {
      type: Number,
      required: true,
    },
    isDirectDeposit: {
      type: Boolean,
      default: false,
    },
    originalTotalCredit: {
      type: Number,
      default: null,
    },
    creditSettledReduction: {
      type: Number,
      default: 0,
    },
    availablePoints: {
      type: Number,
      required: true,
    },
    deposit: {
      type: Number,
      default: 0,
    },
    withdraw: {
      type: Number,
      default: 0,
    },
    casinoReport: {
      type: Number,
      default: 0,
    },
    sportReport: {
      type: Number,
      default: 0,
    },
    finalPoints: {
      type: Number,
      required: true,
    },
    ourSharePercentage: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    ourShareAmount: {
      type: Number,
      required: true,
    },
    partner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Partner',
      default: null,
      index: true,
    },
    partnerNameSnapshot: {
      type: String,
      default: '',
      trim: true,
    },
    partnerSharePercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    partnerShareAmount: {
      type: Number,
      default: 0,
    },
    partnerSplits: {
      type: [
        new mongoose.Schema(
          {
            partner: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'Partner',
              required: true,
            },
            partnerNameSnapshot: {
              type: String,
              default: '',
              trim: true,
            },
            sharePercentage: {
              type: Number,
              required: true,
              min: 0,
              max: 100,
            },
            shareAmount: {
              type: Number,
              required: true,
            },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    netShareAmount: {
      type: Number,
      default: 0,
    },
    uplinePercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    uplineAmount: {
      type: Number,
      default: 0,
    },
    uplineSettlementStatus: {
      type: String,
      enum: ['PENDING', 'SETTLED'],
      default: 'PENDING',
      index: true,
    },
    uplineSettledAmount: {
      type: Number,
      default: 0,
    },
    uplineSettledAt: {
      type: Date,
      default: null,
    },
    shareLabelSnapshot: {
      type: String,
      default: 'OUR SHARE',
      trim: true,
    },
    calculationSnapshot: {
      type: calculationSnapshotSchema,
      required: true,
    },
    remark: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      index: true,
    },
    settlementStatus: {
      type: String,
      enum: ['SETTLED', 'PENDING', 'HOLD', 'CANCELLED'],
      default: 'PENDING',
      index: true,
    },
    settledAmount: {
      type: Number,
      default: 0,
    },
    paymentFormat: {
      type: String,
      enum: ['', 'MONEY', 'TOKEN'],
      default: '',
    },
    paymentMethod: {
      type: String,
      default: '',
      trim: true,
      maxlength: 100,
    },
    handledByPartner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Partner',
      default: null,
      index: true,
    },
    handledByPartnerName: {
      type: String,
      default: '',
      trim: true,
    },
    settledAt: {
      type: Date,
      default: null,
    },
    settlementNotes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

recordSchema.index({ isDeleted: 1, startDate: -1 });
recordSchema.index({ isDeleted: 1, client: 1, startDate: -1 });
recordSchema.index({ isDeleted: 1, site: 1, startDate: -1 });
recordSchema.index({ isDeleted: 1, type: 1, accountType: 1 });
recordSchema.index({ isDeleted: 1, settlementStatus: 1, startDate: -1 });
recordSchema.index({ isDeleted: 1, username: 1, startDate: -1 });
recordSchema.index({ isDeleted: 1, 'partnerSplits.partner': 1, startDate: -1 });

module.exports = mongoose.model('Record', recordSchema);

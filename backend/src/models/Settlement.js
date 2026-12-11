const mongoose = require('mongoose');

const settlementSchema = new mongoose.Schema(
  {
    record: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Record',
      required: true,
      index: true,
    },
    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
      default: null,
      index: true,
    },
    username: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    previousStatus: {
      type: String,
      enum: ['SETTLED', 'PENDING', 'HOLD', 'CANCELLED'],
      required: true,
    },
    newStatus: {
      type: String,
      enum: ['SETTLED', 'PENDING', 'HOLD', 'CANCELLED'],
      required: true,
      index: true,
    },
    settlementDate: {
      type: Date,
      required: true,
      index: true,
    },
    recordDate: {
      type: Date,
      default: null,
    },
    expectedShareAmount: {
      type: Number,
      required: true,
    },
    settledAmount: {
      type: Number,
      required: true,
      default: 0,
    },
    paymentAmount: {
      type: Number,
      default: 0,
    },
    creditDeductedAmount: {
      type: Number,
      default: 0,
    },
    direction: {
      type: String,
      enum: ['', 'PAY_TO_CLIENT', 'TAKE_FROM_CLIENT'],
      default: '',
    },
    userGetsAmount: {
      type: Number,
      default: 0,
    },
    partnersTotalGetsAmount: {
      type: Number,
      default: 0,
    },
    partnerPayouts: [
      {
        partner: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Partner',
          default: null,
        },
        partnerName: {
          type: String,
          default: '',
          trim: true,
        },
        sharePercentage: {
          type: Number,
          default: 0,
        },
        amount: {
          type: Number,
          default: 0,
        },
        role: {
          type: String,
          enum: ['PARTNER_GETS', 'PARTNER_PAYS'],
          default: 'PARTNER_GETS',
        },
      },
    ],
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
    },
    handledByPartnerName: {
      type: String,
      default: '',
      trim: true,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  }
);

settlementSchema.index({ settlementDate: -1 });
settlementSchema.index({ client: 1, settlementDate: -1 });

module.exports = mongoose.model('Settlement', settlementSchema);

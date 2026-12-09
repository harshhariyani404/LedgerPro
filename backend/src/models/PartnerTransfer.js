const mongoose = require('mongoose');

const partnerTransferSchema = new mongoose.Schema(
  {
    fromPartner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Partner',
      required: true,
      index: true,
    },
    fromPartnerName: {
      type: String,
      default: '',
      trim: true,
    },
    toPartner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Partner',
      required: true,
      index: true,
    },
    toPartnerName: {
      type: String,
      default: '',
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    transferDate: {
      type: Date,
      default: Date.now,
      index: true,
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
  },
  {
    timestamps: true,
  }
);

partnerTransferSchema.index({ isDeleted: 1, transferDate: -1 });

module.exports = mongoose.model('PartnerTransfer', partnerTransferSchema);

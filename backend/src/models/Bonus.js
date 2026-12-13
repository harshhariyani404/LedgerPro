const mongoose = require('mongoose');

const bonusSchema = new mongoose.Schema(
  {
    bonusDate: {
      type: Date,
      required: true,
      index: true,
    },
    partner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Partner',
      required: true,
      index: true,
    },
    partnerNameSnapshot: {
      type: String,
      default: '',
      trim: true,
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
    usernameSnapshot: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      index: true,
    },
    site: {
      type: String,
      default: '',
      trim: true,
      maxlength: 100,
    },
    bonusType: {
      type: String,
      default: '',
      trim: true,
      maxlength: 100,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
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

bonusSchema.index({ isDeleted: 1, bonusDate: -1, createdAt: -1 });

module.exports = mongoose.model('Bonus', bonusSchema);

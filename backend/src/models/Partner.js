const mongoose = require('mongoose');

const partnerSchema = new mongoose.Schema(
  {
    partnerName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    username: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    usernameNormalized: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    phone: {
      type: String,
      default: '',
      trim: true,
      maxlength: 40,
    },
    defaultSharePercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    status: {
      type: String,
      enum: ['active', 'archived'],
      default: 'active',
      index: true,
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

partnerSchema.index(
  { usernameNormalized: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
partnerSchema.index({ isDeleted: 1, status: 1, partnerName: 1 });

partnerSchema.pre('validate', function syncNormalized(next) {
  if (this.username) {
    this.usernameNormalized = this.username.trim().toLowerCase();
  }
  next();
});

module.exports = mongoose.model('Partner', partnerSchema);

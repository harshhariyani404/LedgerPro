const mongoose = require('mongoose');

const MASTER_CATEGORIES = ['TYPE', 'ACCOUNT_TYPE', 'SITE', 'REMARK', 'PAYMENT_METHOD'];

const masterDataSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      required: true,
      enum: MASTER_CATEGORIES,
      index: true,
    },
    label: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 100,
    },
    color: {
      type: String,
      default: 'slate',
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 250,
    },
    percentage: {
      type: Number,
      default: null,
      min: 0,
      max: 100,
    },
    subOptions: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

masterDataSchema.index({ category: 1, code: 1 }, { unique: true });
masterDataSchema.index({ category: 1, isActive: 1, sortOrder: 1 });

masterDataSchema.pre('validate', function normalizeCode(next) {
  if (this.label && !this.code) {
    this.code = this.label.trim().toUpperCase().replace(/\s+/g, '_');
  } else if (this.code) {
    this.code = this.code.trim().toUpperCase();
  }
  next();
});

module.exports = mongoose.model('MasterData', masterDataSchema);
module.exports.MASTER_CATEGORIES = MASTER_CATEGORIES;

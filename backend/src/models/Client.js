const mongoose = require('mongoose');

const clientSchema = new mongoose.Schema(
  {
    clientName: {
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
    defaultType: {
      type: String,
      default: '',
      trim: true,
    },
    defaultAccountType: {
      type: String,
      default: '',
      trim: true,
    },
    defaultSite: {
      type: String,
      default: '',
      trim: true,
    },
    defaultSharePercentage: {
      type: Number,
      default: 100,
      min: 0,
      max: 100,
    },
    defaultRemark: {
      type: String,
      default: 'PENDING',
      trim: true,
    },
    partner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Partner',
      default: null,
      index: true,
    },
    partnerSharePercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    partners: {
      type: [
        new mongoose.Schema(
          {
            partner: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'Partner',
              required: true,
            },
            sharePercentage: {
              type: Number,
              required: true,
              min: 0,
              max: 100,
            },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    notes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    status: {
      type: String,
      enum: ['active', 'inactive', 'archived'],
      default: 'active',
      index: true,
    },
    partnerHistory: {
      type: [
        new mongoose.Schema(
          {
            changedAt: { type: Date, default: Date.now },
            action: {
              type: String,
              enum: ['CREATED', 'PARTNERS_UPDATED', 'STATUS_CHANGED', 'UPDATED'],
              default: 'UPDATED',
            },
            summary: { type: String, default: '', trim: true, maxlength: 500 },
            previousPartners: {
              type: [
                new mongoose.Schema(
                  {
                    partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Partner', default: null },
                    partnerName: { type: String, default: '', trim: true },
                    sharePercentage: { type: Number, default: 0 },
                  },
                  { _id: false }
                ),
              ],
              default: [],
            },
            newPartners: {
              type: [
                new mongoose.Schema(
                  {
                    partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Partner', default: null },
                    partnerName: { type: String, default: '', trim: true },
                    sharePercentage: { type: Number, default: 0 },
                  },
                  { _id: false }
                ),
              ],
              default: [],
            },
            previousSharePercentage: { type: Number, default: null },
            newSharePercentage: { type: Number, default: null },
            previousStatus: { type: String, default: '' },
            newStatus: { type: String, default: '' },
          },
          { _id: true }
        ),
      ],
      default: [],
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

clientSchema.index(
  { usernameNormalized: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
clientSchema.index({ isDeleted: 1, status: 1, clientName: 1 });
clientSchema.index({ 'partners.partner': 1 });

clientSchema.pre('validate', function syncNormalized(next) {
  if (this.username) {
    this.usernameNormalized = this.username.trim().toLowerCase();
  }
  next();
});

module.exports = mongoose.model('Client', clientSchema);

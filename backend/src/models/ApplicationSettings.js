const mongoose = require('mongoose');

const applicationSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'default',
      unique: true,
    },
    appName: {
      type: String,
      default: 'LedgerPro Account Manager',
      trim: true,
      maxlength: 100,
    },
    companyName: {
      type: String,
      default: 'LedgerPro Financial Systems',
      trim: true,
      maxlength: 120,
    },
    currencySymbol: {
      type: String,
      default: '₹',
      trim: true,
      maxlength: 10,
    },
    numberFormat: {
      type: String,
      enum: ['en-IN', 'en-US', 'plain'],
      default: 'en-IN',
    },
    dateFormat: {
      type: String,
      enum: ['DD/MM/YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY'],
      default: 'DD/MM/YYYY',
    },
    defaultSharePercentage: {
      type: Number,
      default: 100,
      min: 0,
      max: 100,
    },
    defaultShareLabel: {
      type: String,
      default: 'OUR SHARE',
      trim: true,
      maxlength: 50,
    },
    availableShareLabels: {
      type: [String],
      default: ['OUR SHARE', 'FINAL LENA / DENA', 'NET SHARE'],
    },
    calculationConfig: {
      finalPointsFormula: {
        type: String,
        enum: ['AVAILABLE_MINUS_CREDIT', 'CREDIT_MINUS_AVAILABLE'],
        default: 'AVAILABLE_MINUS_CREDIT',
      },
      roundingMode: {
        type: String,
        enum: ['HALF_UP', 'FLOOR', 'CEIL', 'NONE'],
        default: 'HALF_UP',
      },
      decimalPlaces: {
        type: Number,
        default: 2,
        min: 0,
        max: 4,
      },
      allowNegativeFinalPoints: {
        type: Boolean,
        default: true,
      },
      partnerShareBase: {
        type: String,
        enum: ['OUR_SHARE_AMOUNT', 'FINAL_POINTS'],
        default: 'OUR_SHARE_AMOUNT',
      },
      payTakeConvention: {
        type: String,
        enum: ['POSITIVE_PAY_TO_CLIENT', 'POSITIVE_TAKE_FROM_CLIENT'],
        default: 'POSITIVE_PAY_TO_CLIENT',
      },
    },
    theme: {
      type: String,
      enum: ['light', 'dark'],
      default: 'light',
    },
    tablePreferences: {
      defaultPageSize: {
        type: Number,
        default: 25,
        enum: [10, 25, 50, 100],
      },
      visibleColumns: {
        type: [String],
        default: [
          'startDate',
          'username',
          'type',
          'accountType',
          'site',
          'totalCredit',
          'availablePoints',
          'deposit',
          'withdraw',
          'casinoReport',
          'sportReport',
          'finalPoints',
          'ourSharePercentage',
          'ourShareAmount',
          'partnerShareAmount',
          'payTake',
          'paymentMethod',
          'remark',
        ],
      },
    },
    backupSettings: {
      reminderEnabled: {
        type: Boolean,
        default: true,
      },
      reminderIntervalDays: {
        type: Number,
        default: 7,
        min: 1,
        max: 90,
      },
      lastBackupAt: {
        type: Date,
        default: null,
      },
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('ApplicationSettings', applicationSettingsSchema);

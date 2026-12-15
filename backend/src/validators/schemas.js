const { z } = require('zod');

const setupAdminSchema = z.object({
  username: z.string().trim().min(3, 'Username must be at least 3 characters').max(50),
  email: z.string().trim().email('Valid email address is required'),
  displayName: z.string().trim().min(2).max(80).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

const optionalPercentageSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === '' || val === null) return null;
    return Number(val);
  },
  z
    .number()
    .finite('Percentage must be a valid number')
    .min(0, 'Percentage must be at least 0')
    .max(100, 'Percentage cannot exceed 100')
    .nullable()
    .optional()
);

const subOptionsSchema = z
  .array(z.string().trim().min(1, 'Sub-part cannot be empty').max(80))
  .max(30)
  .optional();

const masterDataCreateSchema = z.object({
  category: z.enum(['TYPE', 'ACCOUNT_TYPE', 'SITE', 'REMARK', 'PAYMENT_METHOD']),
  label: z.string().trim().min(1, 'Label is required').max(100),
  code: z.string().trim().max(100).optional(),
  color: z.string().trim().max(30).optional(),
  description: z.string().trim().max(250).optional(),
  percentage: optionalPercentageSchema,
  subOptions: subOptionsSchema,
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(99999).optional(),
});

const masterDataUpdateSchema = z.object({
  label: z.string().trim().min(1).max(100).optional(),
  code: z.string().trim().min(1).max(100).optional(),
  color: z.string().trim().max(30).optional(),
  description: z.string().trim().max(250).optional(),
  percentage: optionalPercentageSchema,
  subOptions: subOptionsSchema,
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(99999).optional(),
});

const partnerSchema = z.object({
  partnerName: z.string().trim().min(1, 'Partner name is required').max(120),
  username: z.string().trim().min(1, 'Partner code/username is required').max(80),
  phone: z.string().trim().max(40).optional().default(''),
  defaultSharePercentage: z.coerce.number().min(0).max(100).optional().default(0),
  notes: z.string().trim().max(1000).optional().default(''),
  status: z.enum(['active', 'archived']).optional().default('active'),
});

const clientPartnerEntrySchema = z.object({
  partnerId: z.string().trim().min(1, 'Partner is required'),
  sharePercentage: z.coerce.number().finite().min(0).max(100).optional(),
});

const clientSchema = z.object({
  clientName: z.string().trim().min(1, 'Client name is required').max(120),
  username: z.string().trim().min(1, 'Username is required').max(80),
  defaultType: z.string().trim().max(100).optional().default(''),
  defaultAccountType: z.string().trim().max(100).optional().default(''),
  defaultSite: z.string().trim().max(100).optional().default(''),
  defaultSharePercentage: z.coerce.number().min(0).max(100).default(100),
  defaultRemark: z.string().trim().max(100).optional().default('PENDING'),
  partnerId: z.string().trim().optional().nullable(),
  partnerSharePercentage: z.coerce.number().min(0).max(100).optional().default(0),
  partners: z.array(clientPartnerEntrySchema).optional().default([]),
  notes: z.string().trim().max(1000).optional().default(''),
  status: z.enum(['active', 'inactive', 'archived']).optional().default('active'),
});

const clientStatusSchema = z.object({
  status: z.enum(['active', 'inactive', 'archived']),
});

const recordPartnerSplitInputSchema = z.object({
  partnerId: z.string().trim().min(1),
  partnerName: z.string().trim().optional().default(''),
  sharePercentage: z.coerce.number().finite().min(0).max(100).optional(),
});

const recordSchema = z.object({
  startDate: z.union([z.string().min(1), z.date()]),
  clientId: z.string().trim().optional().nullable(),
  username: z.string().trim().min(1, 'Username is required').max(80),
  type: z.string().trim().max(100).optional().default('All Games'),
  accountType: z.string().trim().max(100).optional().default('User'),
  site: z.string().trim().min(1, 'Site is required').max(100),
  isDirectDeposit: z.boolean().optional().default(false),
  totalCredit: z.coerce.number().finite('Total Credit must be a valid number'),
  availablePoints: z.coerce.number().finite('Available Points must be a valid number'),
  deposit: z.coerce.number().finite('Deposit must be a valid number').optional().default(0),
  withdraw: z.coerce.number().finite('Withdraw must be a valid number').optional().default(0),
  casinoReport: z.coerce.number().finite('Casino Report must be a valid number').optional().default(0),
  sportReport: z.coerce.number().finite('Sport Report must be a valid number').optional().default(0),
  ourSharePercentage: z.coerce.number().finite().min(0).max(100),
  partnerId: z.string().trim().optional().nullable(),
  partnerSharePercentage: z.coerce.number().finite().min(0).max(100).optional().default(0),
  partnerSplits: z.array(recordPartnerSplitInputSchema).optional().default([]),
  handledByPartnerId: z.string().trim().optional().nullable(),
  paymentFormat: z.enum(['', 'MONEY', 'TOKEN']).optional().default(''),
  paymentMethod: z.string().trim().max(100).optional().default(''),
  settledAmount: z.coerce.number().finite().optional(),
  remark: z.string().trim().max(100).optional().default('PENDING'),
  notes: z.string().trim().max(500).optional().default(''),
  allowDuplicate: z.boolean().optional().default(false),
});

const calculatePreviewSchema = z.object({
  isDirectDeposit: z.boolean().optional().default(false),
  totalCredit: z.coerce.number().finite().default(0),
  availablePoints: z.coerce.number().finite().default(0),
  deposit: z.coerce.number().finite().optional().default(0),
  withdraw: z.coerce.number().finite().optional().default(0),
  ourSharePercentage: z.coerce.number().finite().min(0).max(100).default(100),
  partnerSharePercentage: z.coerce.number().finite().min(0).max(100).optional().default(0),
  partnerSplits: z.array(recordPartnerSplitInputSchema).optional().default([]),
  handledByPartnerId: z.string().trim().optional().nullable(),
  site: z.string().trim().max(100).optional().default(''),
});

const settlementActionSchema = z.object({
  status: z.enum(['SETTLED', 'PENDING', 'HOLD', 'CANCELLED']),
  settlementDate: z.union([z.string().min(1), z.date()]).optional(),
  recordCreatedDate: z.union([z.string(), z.date()]).optional().nullable(),
  settledAmount: z.coerce.number().finite().optional(),
  paymentAmount: z.coerce.number().finite().min(0).optional(),
  deductFromCredit: z.boolean().optional().default(true),
  paymentFormat: z.enum(['', 'MONEY', 'TOKEN']).optional().default(''),
  paymentMethod: z.string().trim().max(100).optional().default(''),
  handledByPartnerId: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(500).optional().default(''),
  updateRecordRemark: z.boolean().optional().default(true),
});

const partnerTransferSchema = z.object({
  fromPartnerId: z.string().trim().min(1, 'Paying partner is required'),
  toPartnerId: z.string().trim().min(1, 'Receiving partner is required'),
  amount: z.coerce.number().finite().positive('Amount must be greater than 0'),
  transferDate: z.union([z.string().min(1), z.date()]).optional(),
  paymentFormat: z.enum(['', 'MONEY', 'TOKEN']).optional().default('MONEY'),
  paymentMethod: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

const uplineSettlementSchema = z.object({
  status: z.enum(['SETTLED', 'PENDING']),
  settledAmount: z.coerce.number().finite().min(0).optional(),
});

const recordQuickAdjustSchema = z.object({
  mode: z.enum(['D', 'W']),
  creditDelta: z.coerce.number().finite().min(0).optional().default(0),
  depositDelta: z.coerce.number().finite().min(0).optional().default(0),
  availablePoints: z.coerce.number().finite().optional(),
  alsoAdjustAvailable: z.boolean().optional().default(true),
  notes: z.string().trim().max(500).optional(),
});

const directSettlementSchema = z.object({
  clientId: z.string().trim().optional().nullable(),
  username: z.string().trim().max(80).optional().default(''),
  direction: z.enum(['PAY_TO_CLIENT', 'TAKE_FROM_CLIENT']).default('TAKE_FROM_CLIENT'),
  amount: z.coerce.number().finite().positive('Settlement amount must be greater than 0'),
  settlementDate: z.union([z.string().min(1), z.date()]).optional(),
  recordCreatedDate: z.union([z.string(), z.date()]).optional().nullable(),
  paymentFormat: z.enum(['', 'MONEY', 'TOKEN']).optional().default('MONEY'),
  paymentMethod: z.string().trim().max(100).optional().default(''),
  handledByPartnerId: z.string().trim().optional().nullable(),
  deductFromCredit: z.boolean().optional().default(true),
  notes: z.string().trim().max(500).optional().default(''),
});

const settingsUpdateSchema = z.object({
  appName: z.string().trim().min(1).max(100).optional(),
  companyName: z.string().trim().min(1).max(120).optional(),
  currencySymbol: z.string().trim().min(1).max(10).optional(),
  numberFormat: z.enum(['en-IN', 'en-US', 'plain']).optional(),
  dateFormat: z.enum(['DD/MM/YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY']).optional(),
  defaultSharePercentage: z.coerce.number().min(0).max(100).optional(),
  defaultShareLabel: z.string().trim().min(1).max(50).optional(),
  availableShareLabels: z.array(z.string().trim().min(1).max(50)).min(1).optional(),
  calculationConfig: z
    .object({
      finalPointsFormula: z.enum(['AVAILABLE_MINUS_CREDIT', 'CREDIT_MINUS_AVAILABLE']).optional(),
      roundingMode: z.enum(['HALF_UP', 'FLOOR', 'CEIL', 'NONE']).optional(),
      decimalPlaces: z.coerce.number().int().min(0).max(4).optional(),
      allowNegativeFinalPoints: z.boolean().optional(),
      partnerShareBase: z.enum(['OUR_SHARE_AMOUNT', 'FINAL_POINTS']).optional(),
      payTakeConvention: z.enum(['POSITIVE_PAY_TO_CLIENT', 'POSITIVE_TAKE_FROM_CLIENT']).optional(),
    })
    .optional(),
  theme: z.enum(['light', 'dark']).optional(),
  tablePreferences: z
    .object({
      defaultPageSize: z.coerce.number().int().refine((v) => [10, 25, 50, 100].includes(v)).optional(),
      visibleColumns: z.array(z.string()).optional(),
    })
    .optional(),
  backupSettings: z
    .object({
      reminderEnabled: z.boolean().optional(),
      reminderIntervalDays: z.coerce.number().int().min(1).max(90).optional(),
    })
    .optional(),
});

const bonusSchema = z.object({
  bonusDate: z.union([z.string().min(1), z.date()]),
  partnerId: z.string().trim().min(1, 'Partner is required'),
  clientId: z.string().trim().optional().nullable(),
  username: z.string().trim().max(80).optional().default(''),
  site: z.string().trim().max(100).optional().default(''),
  bonusType: z.string().trim().max(100).optional().default(''),
  amount: z.coerce.number().finite('Amount must be a valid number').positive('Bonus amount must be greater than 0'),
  notes: z.string().trim().max(500).optional().default(''),
});

module.exports = {
  setupAdminSchema,
  loginSchema,
  changePasswordSchema,
  masterDataCreateSchema,
  masterDataUpdateSchema,
  partnerSchema,
  clientSchema,
  clientStatusSchema,
  recordSchema,
  calculatePreviewSchema,
  settlementActionSchema,
  directSettlementSchema,
  partnerTransferSchema,
  uplineSettlementSchema,
  recordQuickAdjustSchema,
  bonusSchema,
  settingsUpdateSchema,
};

const mongoose = require('mongoose');
const MasterData = require('../models/MasterData');
const Record = require('../models/Record');
const Client = require('../models/Client');
const Partner = require('../models/Partner');
const { AppError } = require('../middleware/errorHandler');
const { logActivity } = require('./activityLogService');

const INITIAL_MASTER_DATA = [
  { category: 'TYPE', label: 'All Games', code: 'ALL_GAMES', color: 'indigo', sortOrder: 1 },
  { category: 'TYPE', label: 'Individual Game', code: 'INDIVIDUAL_GAME', color: 'blue', sortOrder: 2 },
  { category: 'ACCOUNT_TYPE', label: 'User', code: 'USER', color: 'slate', sortOrder: 1 },
  { category: 'ACCOUNT_TYPE', label: 'Admin', code: 'ADMIN', color: 'purple', sortOrder: 2 },
  { category: 'ACCOUNT_TYPE', label: 'Master', code: 'MASTER', color: 'indigo', sortOrder: 3 },
  { category: 'ACCOUNT_TYPE', label: 'White Label', code: 'WHITE_LABEL', color: 'emerald', sortOrder: 4 },
  { category: 'SITE', label: 'ONS777', code: 'ONS777', color: 'blue', sortOrder: 1 },
  { category: 'REMARK', label: 'SETTLE', code: 'SETTLE', color: 'emerald', sortOrder: 1 },
  { category: 'REMARK', label: 'PENDING', code: 'PENDING', color: 'amber', sortOrder: 2 },
  { category: 'REMARK', label: 'HOLD', code: 'HOLD', color: 'orange', sortOrder: 3 },
  { category: 'REMARK', label: 'CANCELLED', code: 'CANCELLED', color: 'rose', sortOrder: 4 },
  {
    category: 'PAYMENT_METHOD',
    label: 'Cash',
    code: 'CASH',
    color: 'emerald',
    subOptions: ['Cash', 'Havala'],
    sortOrder: 1,
  },
  { category: 'PAYMENT_METHOD', label: 'UPI', code: 'UPI', color: 'blue', sortOrder: 2 },
  {
    category: 'PAYMENT_METHOD',
    label: 'Bank Transfer',
    code: 'BANK_TRANSFER',
    color: 'indigo',
    subOptions: ['UPI', 'IMPS', 'NEFT', 'RTGS'],
    sortOrder: 3,
  },
  { category: 'PAYMENT_METHOD', label: 'USDT / Token', code: 'USDT_TOKEN', color: 'amber', sortOrder: 4 },
  { category: 'PAYMENT_METHOD', label: 'Cheque', code: 'CHEQUE', color: 'slate', sortOrder: 5 },
];

function normalizeSubOptions(subOptions) {
  if (!Array.isArray(subOptions)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of subOptions) {
    const val = String(raw || '').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out;
}

async function backfillDefaultPaymentSubOptions() {
  const defaults = [
    { code: 'CASH', subOptions: ['Cash', 'Havala'] },
    { code: 'BANK_TRANSFER', subOptions: ['UPI', 'IMPS', 'NEFT', 'RTGS'] },
  ];
  for (const entry of defaults) {
    await MasterData.updateOne(
      {
        category: 'PAYMENT_METHOD',
        code: entry.code,
        $or: [{ subOptions: { $exists: false } }, { subOptions: { $size: 0 } }],
      },
      { $set: { subOptions: entry.subOptions } }
    );
  }
}

async function ensureAccountTypeDefaults() {
  const desired = [
    { code: 'USER', label: 'User', color: 'slate', sortOrder: 1 },
    { code: 'ADMIN', label: 'Admin', color: 'purple', sortOrder: 2 },
    { code: 'MASTER', label: 'Master', color: 'indigo', sortOrder: 3 },
    { code: 'WHITE_LABEL', label: 'White Label', color: 'emerald', sortOrder: 4 },
  ];
  for (const item of desired) {
    const existing = await MasterData.findOne({ category: 'ACCOUNT_TYPE', code: item.code });
    if (!existing) {
      await MasterData.create({ category: 'ACCOUNT_TYPE', ...item, isActive: true }).catch(() => {});
    } else if (existing.label === item.code) {
      existing.label = item.label;
      await existing.save();
    }
  }
}

async function ensurePartnerForSiteLabel(siteLabel, siteCode = '') {
  const label = String(siteLabel || '').trim();
  if (!label) return null;
  const normalizedUsername = (siteCode || label)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  const existing = await Partner.findOne({
    isDeleted: false,
    $or: [
      { usernameNormalized: normalizedUsername },
      { partnerName: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    ],
  }).lean();
  if (existing) return existing;
  try {
    return await Partner.create({
      partnerName: label,
      username: (siteCode || label).trim().replace(/\s+/g, '_'),
      status: 'active',
    });
  } catch {
    return Partner.findOne({ isDeleted: false, usernameNormalized: normalizedUsername }).lean();
  }
}

async function ensurePartnersForActiveSites() {
  const sites = await MasterData.find({ category: 'SITE', isActive: true }).lean();
  for (const site of sites) {
    await ensurePartnerForSiteLabel(site.label, site.code);
  }
}

let defaultsSyncedOnce = false;
let defaultsSyncPromise = null;

async function insertManyIgnoreDuplicates(docs) {
  try {
    await MasterData.insertMany(docs, { ordered: false });
  } catch (err) {
    if (err?.code !== 11000 && !err?.writeErrors) {
      throw err;
    }
  }
}

async function ensureDefaultMasterData() {
  if (defaultsSyncPromise) {
    return defaultsSyncPromise;
  }
  defaultsSyncPromise = (async () => {
    try {
      const count = await MasterData.countDocuments();
      if (count === 0) {
        await insertManyIgnoreDuplicates(INITIAL_MASTER_DATA);
        await ensurePartnersForActiveSites();
        defaultsSyncedOnce = true;
        return true;
      }
      const paymentCount = await MasterData.countDocuments({ category: 'PAYMENT_METHOD' });
      if (paymentCount === 0) {
        const paymentDefaults = INITIAL_MASTER_DATA.filter((d) => d.category === 'PAYMENT_METHOD');
        await insertManyIgnoreDuplicates(paymentDefaults);
      }
      await Promise.all([
        backfillDefaultPaymentSubOptions(),
        ensureAccountTypeDefaults(),
        ensurePartnersForActiveSites(),
      ]);
      defaultsSyncedOnce = true;
      return false;
    } finally {
      defaultsSyncPromise = null;
    }
  })();
  return defaultsSyncPromise;
}

async function listMasterData({ category, activeOnly = false } = {}) {
  if (!defaultsSyncedOnce) {
    await ensureDefaultMasterData();
  }
  const query = {};
  if (category) query.category = category;
  if (activeOnly === true || activeOnly === 'true') query.isActive = true;

  const items = await MasterData.find(query)
    .sort({ category: 1, sortOrder: 1, label: 1 })
    .lean();

  return items;
}

async function createMasterData(payload) {
  const code = (payload.code || payload.label)
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');

  let sortOrder = payload.sortOrder;
  if (sortOrder === undefined || sortOrder === null) {
    const last = await MasterData.findOne({ category: payload.category })
      .sort({ sortOrder: -1 })
      .lean();
    sortOrder = last ? last.sortOrder + 1 : 1;
  }

  const item = await MasterData.create({
    category: payload.category,
    label: payload.label.trim(),
    code,
    color: payload.color || 'slate',
    description: payload.description || '',
    percentage: payload.percentage ?? null,
    subOptions: normalizeSubOptions(payload.subOptions),
    isActive: payload.isActive !== undefined ? payload.isActive : true,
    sortOrder,
  });

  await logActivity({
    action: 'MASTER_DATA_CREATED',
    entityType: 'MasterData',
    entityId: item._id,
    summary: `Added ${item.category} option "${item.label}"`,
    newValues: item.toObject(),
  });

  if (item.category === 'SITE' && item.isActive) {
    await ensurePartnerForSiteLabel(item.label, item.code);
  }

  return item;
}

async function updateMasterData(id, updates) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid master data ID.', 400);
  }
  const existing = await MasterData.findById(id);
  if (!existing) {
    throw new AppError('Master data option not found.', 404);
  }
  const previousValues = existing.toObject();

  if (updates.label !== undefined) existing.label = updates.label.trim();
  if (updates.code !== undefined) existing.code = updates.code.trim().toUpperCase();
  if (updates.color !== undefined) existing.color = updates.color;
  if (updates.description !== undefined) existing.description = updates.description;
  if (updates.percentage !== undefined) existing.percentage = updates.percentage;
  if (updates.subOptions !== undefined) existing.subOptions = normalizeSubOptions(updates.subOptions);
  if (updates.isActive !== undefined) existing.isActive = updates.isActive;
  if (updates.sortOrder !== undefined) existing.sortOrder = updates.sortOrder;

  await existing.save();

  await logActivity({
    action: 'MASTER_DATA_UPDATED',
    entityType: 'MasterData',
    entityId: existing._id,
    summary: `Updated ${existing.category} option "${existing.label}"`,
    previousValues,
    newValues: existing.toObject(),
  });

  return existing;
}

async function reorderMasterData(category, orderedIds) {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new AppError('orderedIds array is required.', 400);
  }
  if (orderedIds.some((id) => !mongoose.isValidObjectId(id))) {
    throw new AppError('Invalid master data ID in reorder list.', 400);
  }
  const bulkOps = orderedIds.map((id, idx) => ({
    updateOne: {
      filter: { _id: id, category },
      update: { $set: { sortOrder: idx + 1 } },
    },
  }));
  await MasterData.bulkWrite(bulkOps);

  await logActivity({
    action: 'MASTER_DATA_REORDERED',
    entityType: 'MasterData',
    summary: `Reordered ${category} options`,
    metadata: { category, count: orderedIds.length },
  });

  return listMasterData({ category });
}

async function getMasterDataUsageCount(item) {
  const fieldMap = {
    TYPE: { recordField: 'type', clientField: 'defaultType' },
    ACCOUNT_TYPE: { recordField: 'accountType', clientField: 'defaultAccountType' },
    SITE: { recordField: 'site', clientField: 'defaultSite' },
    REMARK: { recordField: 'remark', clientField: 'defaultRemark' },
    PAYMENT_METHOD: { recordField: 'paymentMethod', clientField: null },
  };
  const mapping = fieldMap[item.category];
  if (!mapping) return { recordCount: 0, clientCount: 0 };

  const values = [item.label, item.code];
  const recordFilter =
    item.category === 'PAYMENT_METHOD' && item.label
      ? {
          isDeleted: false,
          $or: [
            { [mapping.recordField]: { $in: values } },
            {
              [mapping.recordField]: new RegExp(
                `^${String(item.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} - `,
                'i'
              ),
            },
          ],
        }
      : { isDeleted: false, [mapping.recordField]: { $in: values } };

  const [recordCount, clientCount] = await Promise.all([
    Record.countDocuments(recordFilter),
    mapping.clientField
      ? Client.countDocuments({ isDeleted: false, [mapping.clientField]: { $in: values } })
      : Promise.resolve(0),
  ]);
  return { recordCount, clientCount };
}

async function deleteMasterData(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid master data ID.', 400);
  }
  const existing = await MasterData.findById(id);
  if (!existing) {
    throw new AppError('Master data option not found.', 404);
  }

  const { recordCount, clientCount } = await getMasterDataUsageCount(existing);
  if (recordCount > 0 || clientCount > 0) {
    throw new AppError(
      `Cannot delete "${existing.label}" because it is used by ${recordCount} record(s) and ${clientCount} client(s). Disable it instead to preserve historical data.`,
      409
    );
  }

  const prev = existing.toObject();
  await existing.deleteOne();

  await logActivity({
    action: 'MASTER_DATA_DELETED',
    entityType: 'MasterData',
    entityId: id,
    summary: `Deleted unused ${existing.category} option "${existing.label}"`,
    previousValues: prev,
  });

  return { deleted: true, id };
}

module.exports = {
  INITIAL_MASTER_DATA,
  ensureDefaultMasterData,
  ensurePartnerForSiteLabel,
  ensurePartnersForActiveSites,
  listMasterData,
  createMasterData,
  updateMasterData,
  reorderMasterData,
  deleteMasterData,
};

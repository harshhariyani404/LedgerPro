const ApplicationSettings = require('../models/ApplicationSettings');
const MasterData = require('../models/MasterData');

const DEFAULT_MASTER_DATA = [
  // Types
  { category: 'TYPE', label: 'All Games', code: 'ALL_GAMES', color: 'indigo', sortOrder: 1 },
  { category: 'TYPE', label: 'Individual Game', code: 'INDIVIDUAL_GAME', color: 'blue', sortOrder: 2 },
  // Account Types
  { category: 'ACCOUNT_TYPE', label: 'User', code: 'USER', color: 'slate', sortOrder: 1 },
  { category: 'ACCOUNT_TYPE', label: 'Admin', code: 'ADMIN', color: 'purple', sortOrder: 2 },
  { category: 'ACCOUNT_TYPE', label: 'Master', code: 'MASTER', color: 'indigo', sortOrder: 3 },
  { category: 'ACCOUNT_TYPE', label: 'White Label', code: 'WHITE_LABEL', color: 'emerald', sortOrder: 4 },
  // Sites
  { category: 'SITE', label: 'ONS777', code: 'ONS777', color: 'blue', sortOrder: 1 },
  // Remarks / Settlement statuses
  { category: 'REMARK', label: 'SETTLE', code: 'SETTLE', color: 'emerald', sortOrder: 1 },
  { category: 'REMARK', label: 'PENDING', code: 'PENDING', color: 'amber', sortOrder: 2 },
  { category: 'REMARK', label: 'HOLD', code: 'HOLD', color: 'orange', sortOrder: 3 },
  { category: 'REMARK', label: 'CANCELLED', code: 'CANCELLED', color: 'rose', sortOrder: 4 },
];

async function ensureDefaultSettings() {
  try {
    return await ApplicationSettings.findOneAndUpdate(
      { key: 'default' },
      { $setOnInsert: { key: 'default' } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } catch (err) {
    if (err?.code === 11000) {
      const existing = await ApplicationSettings.findOne({ key: 'default' });
      if (existing) return existing;
    }
    throw err;
  }
}

async function ensureDefaultMasterData() {
  const existingCount = await MasterData.countDocuments();
  if (existingCount === 0) {
    try {
      await MasterData.insertMany(DEFAULT_MASTER_DATA, { ordered: false });
    } catch (err) {
      if (err?.code !== 11000 && !err?.writeErrors) throw err;
    }
  }
}

async function ensureDefaultMasterDataAndSettings() {
  await Promise.all([ensureDefaultSettings(), ensureDefaultMasterData()]);
}

module.exports = {
  DEFAULT_MASTER_DATA,
  ensureDefaultSettings,
  ensureDefaultMasterData,
  ensureDefaultMasterDataAndSettings,
};

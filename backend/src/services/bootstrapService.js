const ApplicationSettings = require('../models/ApplicationSettings');
const MasterData = require('../models/MasterData');

const DEFAULT_MASTER_DATA = [
  // Types
  { category: 'TYPE', label: 'All Games', code: 'ALL_GAMES', color: 'indigo', sortOrder: 1 },
  { category: 'TYPE', label: 'Individual Game', code: 'INDIVIDUAL_GAME', color: 'blue', sortOrder: 2 },
  // Account Types
  { category: 'ACCOUNT_TYPE', label: 'USER', code: 'USER', color: 'slate', sortOrder: 1 },
  { category: 'ACCOUNT_TYPE', label: 'ADMIN', code: 'ADMIN', color: 'purple', sortOrder: 2 },
  // Sites
  { category: 'SITE', label: 'ONS777', code: 'ONS777', color: 'blue', sortOrder: 1 },
  // Remarks / Settlement statuses
  { category: 'REMARK', label: 'SETTLE', code: 'SETTLE', color: 'emerald', sortOrder: 1 },
  { category: 'REMARK', label: 'PENDING', code: 'PENDING', color: 'amber', sortOrder: 2 },
  { category: 'REMARK', label: 'HOLD', code: 'HOLD', color: 'orange', sortOrder: 3 },
  { category: 'REMARK', label: 'CANCELLED', code: 'CANCELLED', color: 'rose', sortOrder: 4 },
];

async function ensureDefaultSettings() {
  let settings = await ApplicationSettings.findOne({ key: 'default' });
  if (!settings) {
    settings = await ApplicationSettings.create({ key: 'default' });
  }
  return settings;
}

async function ensureDefaultMasterData() {
  const existingCount = await MasterData.countDocuments();
  if (existingCount === 0) {
    await MasterData.insertMany(DEFAULT_MASTER_DATA);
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

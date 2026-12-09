const ApplicationSettings = require('../models/ApplicationSettings');
const { ensureDefaultSettings } = require('./bootstrapService');
const { logActivity } = require('./activityLogService');

async function getSettings() {
  return ensureDefaultSettings();
}

async function updateSettings(payload) {
  const existing = await ensureDefaultSettings();
  const previous = existing.toObject();

  const calcChanged = Boolean(
    payload.calculationConfig &&
      JSON.stringify(payload.calculationConfig) !== JSON.stringify(existing.calculationConfig?.toObject?.() || existing.calculationConfig)
  );

  if (payload.appName !== undefined) existing.appName = payload.appName;
  if (payload.companyName !== undefined) existing.companyName = payload.companyName;
  if (payload.currencySymbol !== undefined) existing.currencySymbol = payload.currencySymbol;
  if (payload.numberFormat !== undefined) existing.numberFormat = payload.numberFormat;
  if (payload.dateFormat !== undefined) existing.dateFormat = payload.dateFormat;
  if (payload.defaultSharePercentage !== undefined) {
    existing.defaultSharePercentage = payload.defaultSharePercentage;
  }
  if (payload.defaultShareLabel !== undefined) {
    existing.defaultShareLabel = payload.defaultShareLabel;
  }
  if (payload.availableShareLabels !== undefined) {
    existing.availableShareLabels = payload.availableShareLabels;
  }
  if (payload.theme !== undefined) existing.theme = payload.theme;

  if (payload.calculationConfig) {
    existing.calculationConfig = {
      ...(existing.calculationConfig?.toObject?.() || existing.calculationConfig),
      ...payload.calculationConfig,
    };
  }
  if (payload.tablePreferences) {
    existing.tablePreferences = {
      ...(existing.tablePreferences?.toObject?.() || existing.tablePreferences),
      ...payload.tablePreferences,
    };
  }
  if (payload.backupSettings) {
    existing.backupSettings = {
      ...(existing.backupSettings?.toObject?.() || existing.backupSettings),
      ...payload.backupSettings,
    };
  }

  await existing.save();

  await logActivity({
    action: calcChanged ? 'CALCULATION_SETTINGS_UPDATED' : 'SETTINGS_UPDATED',
    entityType: 'ApplicationSettings',
    entityId: existing._id,
    summary: calcChanged
      ? 'Updated calculation engine rules & application settings'
      : 'Updated application settings',
    previousValues: previous,
    newValues: existing.toObject(),
  });

  return existing;
}

module.exports = {
  getSettings,
  getOrCreateSettings: getSettings,
  updateSettings,
};

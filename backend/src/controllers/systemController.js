const settingsService = require('../services/settingsService');
const activityLogService = require('../services/activityLogService');
const backupService = require('../services/backupService');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const getSettings = asyncHandler(async (_req, res) => {
  const data = await settingsService.getSettings();
  res.json({ success: true, data });
});

const updateSettings = asyncHandler(async (req, res) => {
  const data = await settingsService.updateSettings(req.body);
  res.json({ success: true, data });
});

const listActivityLogs = asyncHandler(async (req, res) => {
  const data = await activityLogService.listActivityLogs(req.query);
  res.json({ success: true, data });
});

const downloadBackup = asyncHandler(async (_req, res) => {
  const backup = await backupService.createFullBackup();
  const dateStamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="ledgerpro-backup-${dateStamp}.json"`
  );
  res.send(JSON.stringify(backup, null, 2));
});

const restoreBackup = asyncHandler(async (req, res) => {
  let backupPayload = req.body.backup;
  if (req.file) {
    try {
      backupPayload = JSON.parse(req.file.buffer.toString('utf8'));
    } catch {
      throw new AppError('Uploaded backup file is not valid JSON.', 400);
    }
  }
  const mode = req.body.mode === 'replace' ? 'replace' : 'merge';
  const confirmReplace = req.body.confirmReplace === true || req.body.confirmReplace === 'true';
  const result = await backupService.restoreBackup(backupPayload, { mode, confirmReplace });
  res.json({ success: true, data: result });
});

const previewImport = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new AppError('Please upload a CSV or Excel (.xlsx) file.', 400);
  }
  const preview = await backupService.previewImportRecords(req.file.buffer, req.file.originalname);
  res.json({ success: true, data: preview });
});

const commitImport = asyncHandler(async (req, res) => {
  const { rows, skipDuplicates = true } = req.body;
  const result = await backupService.commitImportRecords(rows, { skipDuplicates });
  res.status(201).json({ success: true, data: result });
});

module.exports = {
  getSettings,
  updateSettings,
  listActivityLogs,
  downloadBackup,
  restoreBackup,
  previewImport,
  commitImport,
};

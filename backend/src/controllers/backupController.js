const backupService = require('../services/backupService');
const { asyncHandler, AppError } = require('../middleware/errorHandler');

const exportBackup = asyncHandler(async (_req, res) => {
  const backup = await backupService.exportFullBackup();
  const json = JSON.stringify(backup, null, 2);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="ledgerpro-backup-${Date.now()}.json"`);
  res.send(Buffer.from(json, 'utf8'));
});

const restoreBackup = asyncHandler(async (req, res) => {
  let payload = req.body.backup || req.body;
  if (req.file && req.file.buffer) {
    try {
      payload = JSON.parse(req.file.buffer.toString('utf8'));
    } catch {
      throw new AppError('Uploaded backup file is not valid JSON.', 400);
    }
  }
  const mode = req.body.mode || req.query.mode || 'merge';
  const confirmReplace = req.body.confirmReplace === true || req.body.confirmReplace === 'true';
  const result = await backupService.restoreBackup(payload, { mode, confirmReplace });
  res.json({ success: true, data: result });
});

const previewImport = asyncHandler(async (req, res) => {
  if (!req.file || !req.file.buffer) {
    throw new AppError('Please upload a CSV or Excel (.xlsx) file.', 400);
  }
  const result = await backupService.previewRecordsImport(req.file.buffer, req.file.originalname);
  res.json({ success: true, data: result });
});

const commitImport = asyncHandler(async (req, res) => {
  const { rows, skipDuplicates = true } = req.body;
  const result = await backupService.commitRecordsImport(rows, { skipDuplicates });
  res.json({ success: true, data: result });
});

module.exports = {
  exportBackup,
  restoreBackup,
  previewImport,
  commitImport,
};

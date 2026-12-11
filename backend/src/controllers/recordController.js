const recordService = require('../services/recordService');
const exportService = require('../services/exportService');
const { asyncHandler } = require('../middleware/errorHandler');

const listRecords = asyncHandler(async (req, res) => {
  const data = await recordService.listRecords(req.query);
  res.json({ success: true, data });
});

const getRecord = asyncHandler(async (req, res) => {
  const record = await recordService.getRecordById(req.params.id);
  res.json({ success: true, data: record });
});

const calculatePreview = asyncHandler(async (req, res) => {
  const result = await recordService.previewCalculation(req.body);
  res.json({ success: true, data: result });
});

const checkDuplicate = asyncHandler(async (req, res) => {
  const dup = await recordService.findPotentialDuplicate(req.body);
  res.json({
    success: true,
    data: {
      hasDuplicate: Boolean(dup),
      existingRecord: dup || null,
    },
  });
});

const getRecordByUser = asyncHandler(async (req, res) => {
  const existing = await recordService.findExistingUserRecord({
    clientId: req.query.clientId || null,
    username: req.query.username || '',
  });
  res.json({
    success: true,
    data: {
      hasExisting: Boolean(existing),
      existingRecord: existing || null,
    },
  });
});

const quickAdjust = asyncHandler(async (req, res) => {
  const record = await recordService.quickAdjustRecord(req.params.id, req.body);
  res.json({ success: true, data: record });
});

const createRecord = asyncHandler(async (req, res) => {
  const record = await recordService.createRecord(req.body);
  res.status(201).json({ success: true, data: record });
});

const updateRecord = asyncHandler(async (req, res) => {
  const record = await recordService.updateRecord(req.params.id, req.body);
  res.json({ success: true, data: record });
});

const deleteRecord = asyncHandler(async (req, res) => {
  const result = await recordService.deleteRecord(req.params.id);
  res.json({ success: true, data: result });
});

const exportRecords = asyncHandler(async (req, res) => {
  const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
  const file = await exportService.exportRecords({ format, filters: req.query });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

module.exports = {
  listRecords,
  getRecord,
  calculatePreview,
  checkDuplicate,
  getRecordByUser,
  quickAdjust,
  createRecord,
  updateRecord,
  deleteRecord,
  exportRecords,
};

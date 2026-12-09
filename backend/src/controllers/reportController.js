const reportService = require('../services/reportService');
const exportService = require('../services/exportService');
const { asyncHandler } = require('../middleware/errorHandler');

const getReport = asyncHandler(async (req, res) => {
  const data = await reportService.generateReport(req.query);
  res.json({ success: true, data });
});

const exportReport = asyncHandler(async (req, res) => {
  const format = ['csv', 'pdf', 'xlsx'].includes(req.query.format) ? req.query.format : 'xlsx';
  const file = await exportService.exportReport({ format, params: req.query });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

module.exports = {
  getReport,
  exportReport,
};

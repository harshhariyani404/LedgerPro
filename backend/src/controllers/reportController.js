const reportService = require('../services/reportService');
const weeklyReportService = require('../services/weeklyReportService');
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

const listWeeklyReports = asyncHandler(async (req, res) => {
  const autoSync = req.query.sync !== 'false';
  const items = await weeklyReportService.listWeeklyReports({
    autoSync,
    site: req.query.site || '',
  });
  res.json({ success: true, data: items });
});

const getWeeklyReport = asyncHandler(async (req, res) => {
  const doc = await weeklyReportService.getWeeklyReportByKey(req.params.weekKey, {
    site: req.query.site || '',
  });
  res.json({ success: true, data: doc });
});

const generateWeeklyReport = asyncHandler(async (req, res) => {
  const target = req.body?.weekKey || req.body?.date || new Date();
  const site = req.body?.site || '';
  const doc = await weeklyReportService.computeAndSaveWeeklyReport(target, {
    site,
    persist: !site,
  });
  res.json({ success: true, data: doc });
});

const exportWeeklyReport = asyncHandler(async (req, res) => {
  const file = await exportService.exportWeeklyReportExcel({
    weekKey: req.params.weekKey,
    site: req.query.site || '',
  });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

module.exports = {
  getReport,
  exportReport,
  listWeeklyReports,
  getWeeklyReport,
  generateWeeklyReport,
  exportWeeklyReport,
};

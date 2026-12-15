const partnerService = require('../services/partnerService');
const exportService = require('../services/exportService');
const { asyncHandler } = require('../middleware/errorHandler');

const listPartners = asyncHandler(async (req, res) => {
  const data = await partnerService.listPartners(req.query);
  res.json({ success: true, data });
});

const listPartnerOptions = asyncHandler(async (req, res) => {
  const includeSites = req.query.includeSites === 'true' || req.query.includeSites === true;
  const partners = await partnerService.listActivePartnersForSelect({ includeSites });
  res.json({ success: true, data: partners });
});

const getPartner = asyncHandler(async (req, res) => {
  const data = await partnerService.getPartnerById(req.params.id, {
    startDate: req.query.startDate || '',
    endDate: req.query.endDate || '',
    site: req.query.site || '',
  });
  res.json({ success: true, data });
});

const createPartner = asyncHandler(async (req, res) => {
  const partner = await partnerService.createPartner(req.body);
  res.status(201).json({ success: true, data: partner });
});

const updatePartner = asyncHandler(async (req, res) => {
  const partner = await partnerService.updatePartner(req.params.id, req.body);
  res.json({ success: true, data: partner });
});

const deleteOrArchivePartner = asyncHandler(async (req, res) => {
  const mode = req.query.mode === 'delete' ? 'delete' : 'archive';
  const result = await partnerService.deleteOrArchivePartner(req.params.id, { mode });
  res.json({ success: true, data: result });
});

const createPartnerTransfer = asyncHandler(async (req, res) => {
  const transfer = await partnerService.createPartnerTransfer(req.body);
  res.status(201).json({ success: true, data: transfer });
});

const deletePartnerTransfer = asyncHandler(async (req, res) => {
  const result = await partnerService.deletePartnerTransfer(req.params.transferId);
  res.json({ success: true, data: result });
});

const exportPartnersReport = asyncHandler(async (req, res) => {
  const file = await exportService.exportPartnersReport({
    search: req.query.search || '',
    status: req.query.status || 'active',
    startDate: req.query.startDate || '',
    endDate: req.query.endDate || '',
    site: req.query.site || '',
  });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

const exportPartnerLedger = asyncHandler(async (req, res) => {
  const file = await exportService.exportPartnerLedger({
    partnerId: req.params.id,
    startDate: req.query.startDate || '',
    endDate: req.query.endDate || '',
    site: req.query.site || '',
  });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

module.exports = {
  listPartners,
  listPartnerOptions,
  getPartner,
  createPartner,
  updatePartner,
  deleteOrArchivePartner,
  createPartnerTransfer,
  deletePartnerTransfer,
  exportPartnersReport,
  exportPartnerLedger,
};

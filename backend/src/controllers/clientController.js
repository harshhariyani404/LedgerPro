const clientService = require('../services/clientService');
const exportService = require('../services/exportService');
const { asyncHandler } = require('../middleware/errorHandler');

const listClients = asyncHandler(async (req, res) => {
  const data = await clientService.listClients(req.query);
  res.json({ success: true, data });
});

const listClientOptions = asyncHandler(async (req, res) => {
  const includeInactive = req.query.includeInactive === 'true' || req.query.includeInactive === '1';
  const clients = await clientService.listAllActiveClientsForSelect({ includeInactive });
  res.json({ success: true, data: clients });
});

const getClient = asyncHandler(async (req, res) => {
  const data = await clientService.getClientById(req.params.id, {
    startDate: req.query.startDate || '',
    endDate: req.query.endDate || '',
    site: req.query.site || '',
  });
  res.json({ success: true, data });
});

const createClient = asyncHandler(async (req, res) => {
  const client = await clientService.createClient(req.body);
  res.status(201).json({ success: true, data: client });
});

const updateClient = asyncHandler(async (req, res) => {
  const client = await clientService.updateClient(req.params.id, req.body);
  res.json({ success: true, data: client });
});

const updateClientStatus = asyncHandler(async (req, res) => {
  const client = await clientService.updateClientStatus(req.params.id, req.body.status);
  res.json({ success: true, data: client });
});

const deleteOrArchiveClient = asyncHandler(async (req, res) => {
  const mode = req.query.mode === 'delete' ? 'delete' : 'archive';
  const result = await clientService.deleteOrArchiveClient(req.params.id, { mode });
  res.json({ success: true, data: result });
});

const exportClientsReport = asyncHandler(async (req, res) => {
  const file = await exportService.exportClientsReport({
    search: req.query.search || '',
    status: req.query.status || 'non_archived',
    overallStatus: req.query.overallStatus || '',
    startDate: req.query.startDate || '',
    endDate: req.query.endDate || '',
    site: req.query.site || '',
  });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

const exportClientLedger = asyncHandler(async (req, res) => {
  const file = await exportService.exportClientLedger({
    clientId: req.params.id,
    startDate: req.query.startDate || '',
    endDate: req.query.endDate || '',
    site: req.query.site || '',
  });
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
});

module.exports = {
  listClients,
  listClientOptions,
  getClient,
  createClient,
  updateClient,
  updateClientStatus,
  deleteOrArchiveClient,
  exportClientsReport,
  exportClientLedger,
};

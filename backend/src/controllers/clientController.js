const clientService = require('../services/clientService');
const { asyncHandler } = require('../middleware/errorHandler');

const listClients = asyncHandler(async (req, res) => {
  const data = await clientService.listClients(req.query);
  res.json({ success: true, data });
});

const listClientOptions = asyncHandler(async (_req, res) => {
  const clients = await clientService.listAllActiveClientsForSelect();
  res.json({ success: true, data: clients });
});

const getClient = asyncHandler(async (req, res) => {
  const data = await clientService.getClientById(req.params.id);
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

const deleteOrArchiveClient = asyncHandler(async (req, res) => {
  const mode = req.query.mode === 'delete' ? 'delete' : 'archive';
  const result = await clientService.deleteOrArchiveClient(req.params.id, { mode });
  res.json({ success: true, data: result });
});

module.exports = {
  listClients,
  listClientOptions,
  getClient,
  createClient,
  updateClient,
  deleteOrArchiveClient,
};

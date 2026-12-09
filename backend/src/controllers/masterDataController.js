const masterDataService = require('../services/masterDataService');
const { asyncHandler } = require('../middleware/errorHandler');

const listMasterData = asyncHandler(async (req, res) => {
  const items = await masterDataService.listMasterData(req.query);
  res.json({ success: true, data: items });
});

const createMasterData = asyncHandler(async (req, res) => {
  const item = await masterDataService.createMasterData(req.body);
  res.status(201).json({ success: true, data: item });
});

const updateMasterData = asyncHandler(async (req, res) => {
  const item = await masterDataService.updateMasterData(req.params.id, req.body);
  res.json({ success: true, data: item });
});

const reorderMasterData = asyncHandler(async (req, res) => {
  const items = await masterDataService.reorderMasterData(req.body.category, req.body.orderedIds);
  res.json({ success: true, data: items });
});

const deleteMasterData = asyncHandler(async (req, res) => {
  const result = await masterDataService.deleteMasterData(req.params.id);
  res.json({ success: true, data: result });
});

module.exports = {
  listMasterData,
  createMasterData,
  updateMasterData,
  reorderMasterData,
  deleteMasterData,
};

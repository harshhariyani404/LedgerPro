const settlementService = require('../services/settlementService');
const { asyncHandler } = require('../middleware/errorHandler');

const listSettlementRecords = asyncHandler(async (req, res) => {
  const data = await settlementService.listSettlementRecords(req.query);
  res.json({ success: true, data });
});

const getHistory = asyncHandler(async (req, res) => {
  const data = await settlementService.getSettlementHistory(req.query);
  res.json({ success: true, data });
});

const getClientTotals = asyncHandler(async (req, res) => {
  const data = await settlementService.getClientSettlementTotals(req.query);
  res.json({ success: true, data });
});

const getOverview = asyncHandler(async (req, res) => {
  const data = await settlementService.getSettlementOverview(req.query);
  res.json({ success: true, data });
});

const updateRecordSettlement = asyncHandler(async (req, res) => {
  const data = await settlementService.updateSettlementStatus(req.params.recordId, req.body);
  res.json({ success: true, data });
});

const createDirectSettlement = asyncHandler(async (req, res) => {
  const data = await settlementService.createDirectSettlement(req.body);
  res.status(201).json({ success: true, data });
});

module.exports = {
  listSettlementRecords,
  getHistory,
  getClientTotals,
  getOverview,
  updateRecordSettlement,
  createDirectSettlement,
};

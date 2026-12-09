const uplineService = require('../services/uplineService');
const { asyncHandler } = require('../middleware/errorHandler');

const getOverview = asyncHandler(async (req, res) => {
  const data = await uplineService.getUplineOverview(req.query);
  res.json({ success: true, data });
});

const updateSettlement = asyncHandler(async (req, res) => {
  const record = await uplineService.updateUplineSettlement(req.params.recordId, req.body);
  res.json({ success: true, data: record });
});

module.exports = {
  getOverview,
  updateSettlement,
};

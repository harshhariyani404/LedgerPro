const activityLogService = require('../services/activityLogService');
const { asyncHandler } = require('../middleware/errorHandler');

const listActivityLogs = asyncHandler(async (req, res) => {
  const data = await activityLogService.listActivityLogs(req.query);
  res.json({ success: true, data });
});

module.exports = {
  listActivityLogs,
};

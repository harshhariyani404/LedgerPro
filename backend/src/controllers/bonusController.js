const bonusService = require('../services/bonusService');
const { asyncHandler } = require('../middleware/errorHandler');

const listBonuses = asyncHandler(async (req, res) => {
  const data = await bonusService.listBonuses(req.query);
  res.json({ success: true, data });
});

const createBonus = asyncHandler(async (req, res) => {
  const bonus = await bonusService.createBonus(req.body);
  res.status(201).json({ success: true, data: bonus });
});

const updateBonus = asyncHandler(async (req, res) => {
  const bonus = await bonusService.updateBonus(req.params.id, req.body);
  res.json({ success: true, data: bonus });
});

const deleteBonus = asyncHandler(async (req, res) => {
  const result = await bonusService.deleteBonus(req.params.id);
  res.json({ success: true, data: result });
});

module.exports = {
  listBonuses,
  createBonus,
  updateBonus,
  deleteBonus,
};

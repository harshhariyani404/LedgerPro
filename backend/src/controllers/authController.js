const authService = require('../services/authService');
const { asyncHandler } = require('../middleware/errorHandler');

const getSetupStatus = asyncHandler(async (_req, res) => {
  const status = await authService.getSetupStatus();
  res.json({ success: true, data: status });
});

const setupAdmin = asyncHandler(async (req, res) => {
  const result = await authService.setupFirstAdmin(req.body);
  res.status(201).json({ success: true, data: result });
});

const login = asyncHandler(async (req, res) => {
  const result = await authService.loginAdmin(req.body);
  res.json({ success: true, data: result });
});

const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: { admin: authService.sanitizeAdmin(req.admin) } });
});

const logout = asyncHandler(async (_req, res) => {
  res.json({ success: true, message: 'Logged out successfully.' });
});

const changePassword = asyncHandler(async (req, res) => {
  const result = await authService.changePassword(req.admin._id, req.body);
  res.json({ success: true, message: 'Password updated successfully.', data: result });
});

module.exports = {
  getSetupStatus,
  setupAdmin,
  login,
  me,
  logout,
  changePassword,
};

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');
const env = require('../config/env');
const { AppError } = require('../middleware/errorHandler');
const { ensureDefaultMasterData } = require('./masterDataService');
const { getOrCreateSettings } = require('./settingsService');
const { logActivity } = require('./activityLogService');

function sanitizeAdmin(adminDoc) {
  if (!adminDoc) return null;
  const obj = typeof adminDoc.toObject === 'function' ? adminDoc.toObject() : { ...adminDoc };
  delete obj.passwordHash;
  return obj;
}

function issueToken(admin) {
  return jwt.sign(
    {
      sub: String(admin._id),
      username: admin.username,
      role: 'admin',
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

async function getSetupStatus() {
  const count = await Admin.countDocuments();
  return { hasAdmin: count > 0 };
}

async function setupFirstAdmin({ username, email, displayName, password }) {
  const existingCount = await Admin.countDocuments();
  if (existingCount > 0) {
    throw new AppError('Administrator account already exists. Please log in instead.', 403);
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await Admin.create({
    username: username.trim().toLowerCase(),
    email: email.trim().toLowerCase(),
    displayName: displayName?.trim() || 'Administrator',
    passwordHash,
    lastLoginAt: new Date(),
  });

  await Promise.all([ensureDefaultMasterData(), getOrCreateSettings()]);

  await logActivity({
    action: 'ADMIN_INITIALIZED',
    entityType: 'Admin',
    entityId: admin._id,
    summary: `Initialized single-admin account "${admin.username}"`,
  });

  const token = issueToken(admin);
  return {
    token,
    admin: sanitizeAdmin(admin),
  };
}

async function loginAdmin({ identifier, password }) {
  const normalized = identifier.trim().toLowerCase();
  const admin = await Admin.findOne({
    $or: [{ username: normalized }, { email: normalized }],
  }).select('+passwordHash');

  if (!admin) {
    throw new AppError('Invalid username/email or password.', 401);
  }

  const valid = await bcrypt.compare(password, admin.passwordHash);
  if (!valid) {
    throw new AppError('Invalid username/email or password.', 401);
  }

  admin.lastLoginAt = new Date();
  await admin.save();

  await Promise.all([ensureDefaultMasterData(), getOrCreateSettings()]);

  await logActivity({
    action: 'AUTH_LOGIN',
    entityType: 'Admin',
    entityId: admin._id,
    summary: `Admin "${admin.username}" signed in`,
  });

  const token = issueToken(admin);
  return {
    token,
    admin: sanitizeAdmin(admin),
  };
}

async function changePassword(adminId, { currentPassword, newPassword }) {
  const admin = await Admin.findById(adminId).select('+passwordHash');
  if (!admin) {
    throw new AppError('Admin account not found.', 404);
  }

  const valid = await bcrypt.compare(currentPassword, admin.passwordHash);
  if (!valid) {
    throw new AppError('Current password is incorrect.', 400);
  }

  if (currentPassword === newPassword) {
    throw new AppError('New password must be different from the current password.', 400);
  }

  admin.passwordHash = await bcrypt.hash(newPassword, 12);
  admin.passwordChangedAt = new Date();
  await admin.save();

  await logActivity({
    action: 'PASSWORD_CHANGED',
    entityType: 'Admin',
    entityId: admin._id,
    summary: 'Admin password was updated',
  });

  const token = issueToken(admin);
  return { token, admin: sanitizeAdmin(admin) };
}

module.exports = {
  sanitizeAdmin,
  getSetupStatus,
  setupFirstAdmin,
  loginAdmin,
  changePassword,
};

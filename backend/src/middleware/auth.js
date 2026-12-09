const jwt = require('jsonwebtoken');
const env = require('../config/env');
const Admin = require('../models/Admin');
const { AppError } = require('./errorHandler');

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!token) {
      return next(new AppError('Authentication required. Please log in.', 401));
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.jwtSecret);
    } catch {
      return next(new AppError('Session expired or invalid token. Please log in again.', 401));
    }

    const admin = await Admin.findById(decoded.sub).select('-passwordHash');
    if (!admin) {
      return next(new AppError('Admin account not found.', 401));
    }

    if (admin.passwordChangedAt && decoded.iat) {
      const changedAtSec = Math.floor(admin.passwordChangedAt.getTime() / 1000);
      if (decoded.iat < changedAtSec) {
        return next(new AppError('Password was changed. Please log in again.', 401));
      }
    }

    req.admin = admin;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  requireAuth,
};

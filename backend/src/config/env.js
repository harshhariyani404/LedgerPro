const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const rootEnv = path.resolve(__dirname, '../../../.env');
const backendEnv = path.resolve(__dirname, '../../.env');

if (fs.existsSync(backendEnv)) {
  require('dotenv').config({ path: backendEnv });
} else if (fs.existsSync(rootEnv)) {
  require('dotenv').config({ path: rootEnv });
}

let fallbackDevSecret = null;

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  if (!fallbackDevSecret) {
    fallbackDevSecret = crypto.randomBytes(48).toString('hex');
  }
  return fallbackDevSecret;
}

module.exports = {
  get port() {
    return Number(process.env.PORT) || 5050;
  },
  get nodeEnv() {
    return process.env.NODE_ENV || 'development';
  },
  get mongodbUri() {
    return process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/ledgerpro_accounts';
  },
  get jwtSecret() {
    return getJwtSecret();
  },
  get jwtExpiresIn() {
    return process.env.JWT_EXPIRES_IN || '7d';
  },
  get authRateLimitMax() {
    return Number(process.env.AUTH_RATE_LIMIT_MAX) || 30;
  },
  get apiRateLimitMax() {
    return Number(process.env.API_RATE_LIMIT_MAX) || 1000;
  },
};

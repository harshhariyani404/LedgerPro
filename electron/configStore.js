const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, safeStorage } = require('electron');

function getConfigDir() {
  return app.getPath('userData');
}

function getRuntimeConfigPath() {
  return path.join(getConfigDir(), 'runtime-config.json');
}

function getSessionTokenPath() {
  return path.join(getConfigDir(), 'admin-session.bin');
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function loadRuntimeConfig() {
  ensureDir(getConfigDir());
  const filePath = getRuntimeConfigPath();
  const fileExisted = fs.existsSync(filePath);
  let config = {};
  if (fileExisted) {
    try {
      config = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      config = {};
    }
  }

  let updated = false;
  if (!config.jwtSecret) {
    config.jwtSecret = crypto.randomBytes(48).toString('hex');
    updated = true;
  }
  if (config.dbSetupCompleted === undefined) {
    if (fileExisted && config.mongodbUri) {
      config.dbSetupCompleted = true;
      config.dbMode = config.mongodbUri.startsWith('mongodb+srv://') ? 'cloud' : 'local';
    } else {
      config.dbSetupCompleted = false;
      config.dbMode = null;
      config.mongodbUri = process.env.MONGODB_URI || '';
    }
    updated = true;
  }

  if (updated) {
    fs.writeFileSync(filePath, JSON.stringify(config, null, 2), 'utf8');
  }
  return config;
}

function updateRuntimeConfig(partial) {
  const current = loadRuntimeConfig();
  const next = { ...current, ...partial };
  fs.writeFileSync(getRuntimeConfigPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function saveAuthToken(token) {
  if (!token || typeof token !== 'string') return false;
  ensureDir(getConfigDir());
  const filePath = getSessionTokenPath();
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(token);
    fs.writeFileSync(filePath, encrypted);
    return true;
  }
  // Fallback if OS keyring unavailable in headless test environment
  fs.writeFileSync(filePath, Buffer.from(token, 'utf8'));
  return true;
}

function getAuthToken() {
  const filePath = getSessionTokenPath();
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath);
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(raw);
    }
    return raw.toString('utf8');
  } catch {
    return null;
  }
}

function clearAuthToken() {
  const filePath = getSessionTokenPath();
  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore cleanup error
    }
  }
  return true;
}

function maskMongoUri(uri) {
  if (!uri) return '';
  try {
    return uri.replace(/\/\/([^:@]+):([^@]+)@/, '//$1:****@');
  } catch {
    return 'configured';
  }
}

module.exports = {
  loadRuntimeConfig,
  updateRuntimeConfig,
  saveAuthToken,
  getAuthToken,
  clearAuthToken,
  maskMongoUri,
};

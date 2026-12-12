const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');

function isLocalMongoInstalled() {
  if (process.platform === 'win32') {
    const roots = [
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'MongoDB', 'Server'),
      process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'MongoDB', 'Server'),
    ].filter(Boolean);
    for (const root of roots) {
      try {
        if (!fs.existsSync(root)) continue;
        const versions = fs.readdirSync(root);
        for (const v of versions) {
          if (fs.existsSync(path.join(root, v, 'bin', 'mongod.exe'))) {
            return true;
          }
        }
      } catch {
        // ignore fs probe error
      }
    }
    return false;
  }
  return fs.existsSync('/usr/bin/mongod') || fs.existsSync('/usr/local/bin/mongod') || fs.existsSync('/opt/homebrew/bin/mongod');
}

async function seedConnectedDatabase() {
  try {
    const { getOrCreateSettings } = require(path.resolve(__dirname, '../backend/src/services/settingsService'));
    const { ensureDefaultMasterData } = require(path.resolve(__dirname, '../backend/src/services/masterDataService'));
    await Promise.all([getOrCreateSettings(), ensureDefaultMasterData()]);
  } catch {
    // non-fatal; endpoints also lazily ensure defaults
  }
}

function writeErrorLog(msg) {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'startup-error.log'), `[${new Date().toISOString()}] ${msg}\n`, 'utf8');
  } catch {
    // ignore logging error
  }
}

process.on('uncaughtException', (err) => {
  writeErrorLog(`uncaughtException: ${err && err.stack ? err.stack : String(err)}`);
});

process.on('unhandledRejection', (err) => {
  writeErrorLog(`unhandledRejection: ${err && err.stack ? err.stack : String(err)}`);
});
const {
  loadRuntimeConfig,
  updateRuntimeConfig,
  saveAuthToken,
  getAuthToken,
  clearAuthToken,
  maskMongoUri,
} = require('./configStore');

let mainWindow = null;
let backendInstance = null;
let apiBaseUrl = 'http://127.0.0.1:5050/api';
let isQuitting = false;

const isDev = process.env.NODE_ENV === 'development' && !app.isPackaged;

function loadEnvIfPresent() {
  const dotenvPath = app.isPackaged
    ? path.join(path.dirname(process.execPath), '.env')
    : path.resolve(__dirname, '../.env');
  if (fs.existsSync(dotenvPath)) {
    require('dotenv').config({ path: dotenvPath });
  }
}

async function startEmbeddedBackend() {
  const runtimeConfig = loadRuntimeConfig();
  const hasEnvMongoUri = Boolean(process.env.MONGODB_URI);
  process.env.JWT_SECRET = process.env.JWT_SECRET || runtimeConfig.jwtSecret;
  if (!hasEnvMongoUri && runtimeConfig.mongodbUri) {
    process.env.MONGODB_URI = runtimeConfig.mongodbUri;
  }
  process.env.NODE_ENV = process.env.NODE_ENV || 'production';

  const shouldSkipDbConnect = !hasEnvMongoUri && !runtimeConfig.dbSetupCompleted;
  const { startServer } = require(path.resolve(__dirname, '../backend/src/server'));
  // Try preferred port 5050 first; if busy, fall back to ephemeral port 0
  try {
    backendInstance = await startServer({
      port: Number(process.env.PORT) || 5050,
      host: '127.0.0.1',
      skipDbConnect: shouldSkipDbConnect,
    });
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      backendInstance = await startServer({
        port: 0,
        host: '127.0.0.1',
        skipDbConnect: shouldSkipDbConnect,
      });
    } else {
      throw err;
    }
  }
  const address = backendInstance.server.address();
  const port = typeof address === 'object' && address ? address.port : 5050;
  apiBaseUrl = `http://127.0.0.1:${port}/api`;
  return apiBaseUrl;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'LedgerPro Account Manager',
    backgroundColor: '#0f172a',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Remove default menu bar in production for clean SaaS look
  if (!isDev) {
    Menu.setApplicationMenu(null);
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Security: disallow unexpected navigations or popup windows
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedOrigin = isDev ? 'http://127.0.0.1:5173' : 'file://';
    if (!targetUrl.startsWith(allowedOrigin)) {
      event.preventDefault();
    }
  });

  if (isDev) {
    const devUrl = process.env.ELECTRON_START_URL || 'http://127.0.0.1:5173';
    mainWindow.loadURL(devUrl);
  } else {
    const indexPath = path.resolve(__dirname, '../frontend/dist/index.html');
    mainWindow.loadFile(indexPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  ipcMain.handle('app:get-info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    apiBaseUrl,
  }));

  ipcMain.handle('auth:get-token', () => getAuthToken());
  ipcMain.handle('auth:set-token', (_event, token) => saveAuthToken(token));
  ipcMain.handle('auth:clear-token', () => clearAuthToken());

  ipcMain.handle('app:print-window', async () => {
    if (!mainWindow) return { ok: false };
    mainWindow.webContents.print({ printBackground: true });
    return { ok: true };
  });

  ipcMain.handle('app:print-to-pdf', async (_event, defaultFilename = 'report.pdf') => {
    if (!mainWindow) return { ok: false, canceled: true };
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Save PDF Report',
      defaultPath: defaultFilename,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    const pdfBuffer = await mainWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      landscape: true,
    });
    fs.writeFileSync(filePath, pdfBuffer);
    return { ok: true, filePath };
  });

  ipcMain.handle('db:get-config-status', () => {
    const runtimeConfig = loadRuntimeConfig();
    const activeUri = process.env.MONGODB_URI || runtimeConfig.mongodbUri || '';
    const hasEnvOverride = Boolean(process.env.MONGODB_URI && !runtimeConfig.dbSetupCompleted);
    return {
      maskedUri: maskMongoUri(activeUri),
      hasEnvOverride,
      dbSetupCompleted: Boolean(runtimeConfig.dbSetupCompleted || process.env.MONGODB_URI),
      dbMode:
        runtimeConfig.dbMode ||
        (activeUri.startsWith('mongodb+srv://') ? 'cloud' : activeUri ? 'local' : null),
      localMongoInstalled: isLocalMongoInstalled(),
    };
  });

  ipcMain.handle('db:update-mongo-uri', async (_event, newUri) => {
    if (typeof newUri !== 'string' || (!newUri.startsWith('mongodb://') && !newUri.startsWith('mongodb+srv://'))) {
      return { ok: false, error: 'URI must start with mongodb:// or mongodb+srv://' };
    }
    const cleanUri = newUri.trim();
    const mode = cleanUri.startsWith('mongodb+srv://') ? 'cloud' : 'local';
    const { reconnectDatabase } = require(path.resolve(__dirname, '../backend/src/config/db'));
    process.env.MONGODB_URI = cleanUri;
    const status = await reconnectDatabase(cleanUri);
    if (status.connected) {
      updateRuntimeConfig({ mongodbUri: cleanUri, dbSetupCompleted: true, dbMode: mode });
      await seedConnectedDatabase();
    }
    return {
      ok: status.connected,
      error: status.lastError || null,
      maskedUri: maskMongoUri(cleanUri),
      dbMode: mode,
      dbSetupCompleted: status.connected,
      localMongoInstalled: isLocalMongoInstalled(),
    };
  });

  ipcMain.handle('db:configure-connection', async (_event, payload = {}) => {
    const mode = payload.mode === 'cloud' ? 'cloud' : 'local';
    const targetUri =
      mode === 'local'
        ? (typeof payload.uri === 'string' && payload.uri.trim()) || 'mongodb://127.0.0.1:27017/ledgerpro_accounts'
        : String(payload.uri || '').trim();

    if (!targetUri.startsWith('mongodb://') && !targetUri.startsWith('mongodb+srv://')) {
      return {
        ok: false,
        error: 'Please paste a valid MongoDB URI starting with mongodb:// or mongodb+srv://',
        localMongoInstalled: isLocalMongoInstalled(),
      };
    }

    const { reconnectDatabase } = require(path.resolve(__dirname, '../backend/src/config/db'));
    process.env.MONGODB_URI = targetUri;
    const status = await reconnectDatabase(targetUri);
    if (!status.connected) {
      return {
        ok: false,
        error: status.lastError || 'Failed to connect to MongoDB.',
        localMongoInstalled: isLocalMongoInstalled(),
      };
    }

    updateRuntimeConfig({ mongodbUri: targetUri, dbSetupCompleted: true, dbMode: mode });
    await seedConnectedDatabase();
    return {
      ok: true,
      maskedUri: maskMongoUri(targetUri),
      dbMode: mode,
      dbSetupCompleted: true,
      localMongoInstalled: isLocalMongoInstalled(),
    };
  });

  ipcMain.handle('app:open-external', async (_event, url) => {
    if (typeof url === 'string' && url.startsWith('https://www.mongodb.com/')) {
      await shell.openExternal(url);
      return { ok: true };
    }
    return { ok: false };
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      loadEnvIfPresent();
      if (!isDev) {
        await startEmbeddedBackend();
      } else {
        apiBaseUrl = `http://127.0.0.1:${process.env.PORT || 5050}/api`;
      }
      registerIpcHandlers();
      createWindow();
    } catch (err) {
      const details = err && err.stack ? err.stack : String(err);
      writeErrorLog(`startup error: ${details}`);
      dialog.showErrorBox('LedgerPro Startup Error', details);
      app.quit();
    }
  });
}

app.on('before-quit', async (event) => {
  if (isQuitting) return;
  if (backendInstance && typeof backendInstance.shutdown === 'function') {
    event.preventDefault();
    isQuitting = true;
    try {
      await backendInstance.shutdown();
    } catch {
      // ensure app still exits cleanly
    }
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');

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
  process.env.JWT_SECRET = process.env.JWT_SECRET || runtimeConfig.jwtSecret;
  process.env.MONGODB_URI = process.env.MONGODB_URI || runtimeConfig.mongodbUri;
  process.env.NODE_ENV = process.env.NODE_ENV || 'production';

  const { startServer } = require(path.resolve(__dirname, '../backend/src/server'));
  // Try preferred port 5050 first; if busy, fall back to ephemeral port 0
  try {
    backendInstance = await startServer({ port: Number(process.env.PORT) || 5050, host: '127.0.0.1' });
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      backendInstance = await startServer({ port: 0, host: '127.0.0.1' });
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
    return {
      maskedUri: maskMongoUri(process.env.MONGODB_URI || runtimeConfig.mongodbUri),
      hasEnvOverride: Boolean(process.env.MONGODB_URI),
    };
  });

  ipcMain.handle('db:update-mongo-uri', async (_event, newUri) => {
    if (typeof newUri !== 'string' || (!newUri.startsWith('mongodb://') && !newUri.startsWith('mongodb+srv://'))) {
      return { ok: false, error: 'URI must start with mongodb:// or mongodb+srv://' };
    }
    updateRuntimeConfig({ mongodbUri: newUri.trim() });
    process.env.MONGODB_URI = newUri.trim();
    const { reconnectDatabase } = require(path.resolve(__dirname, '../backend/src/config/db'));
    const status = await reconnectDatabase(newUri.trim());
    return { ok: status.connected, error: status.lastError || null, maskedUri: maskMongoUri(newUri.trim()) };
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

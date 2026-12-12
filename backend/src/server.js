const http = require('http');
const { createApp } = require('./app');
const env = require('./config/env');
const { connectDatabase, disconnectDatabase, getDatabaseStatus } = require('./config/db');
const { getOrCreateSettings } = require('./services/settingsService');
const { ensureDefaultMasterData } = require('./services/masterDataService');
const { syncRecordsWithDepositOrWithdraw } = require('./services/recordService');

async function seedIfConnected(dbStatus) {
  if (!dbStatus.connected) return;
  try {
    await Promise.all([getOrCreateSettings(), ensureDefaultMasterData()]);
    const updated = await syncRecordsWithDepositOrWithdraw();
    if (updated > 0) {
      console.log(`[Seed] Recalculated ${updated} existing record(s) with deposit/withdraw values.`);
    }
  } catch (err) {
    console.error('[Seed] Initial seed check warning:', err.message);
  }
}

async function startServer(options = {}) {
  const port = options.port !== undefined ? options.port : env.port;
  const host = options.host || '127.0.0.1';

  const dbStatus = options.skipDbConnect
    ? getDatabaseStatus()
    : await connectDatabase();
  if (!options.skipDbConnect) {
    await seedIfConnected(dbStatus);
  }

  const app = createApp();
  const server = http.createServer(app);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  console.log(`[LedgerPro API] Listening on http://${host}:${actualPort} (DB: ${dbStatus.stateLabel})`);

  async function shutdown() {
    await new Promise((resolve) => server.close(() => resolve()));
    await disconnectDatabase();
  }

  return { app, server, shutdown };
}

if (require.main === module) {
  let instance = null;
  startServer()
    .then((inst) => {
      instance = inst;
    })
    .catch((err) => {
      console.error('[LedgerPro API] Fatal startup error:', err);
      process.exit(1);
    });

  const handleSignal = async (signal) => {
    console.log(`[LedgerPro API] Received ${signal}. Shutting down gracefully...`);
    if (instance) {
      await instance.shutdown();
    }
    process.exit(0);
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
}

module.exports = { startServer };

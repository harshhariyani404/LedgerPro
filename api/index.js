const { connectDatabase } = require('../backend/src/config/db');
const { createApp } = require('../backend/src/app');
const { getOrCreateSettings } = require('../backend/src/services/settingsService');
const { ensureDefaultMasterData } = require('../backend/src/services/masterDataService');

const app = createApp();
let initPromise = null;

async function ensureReady() {
  if (!initPromise) {
    initPromise = (async () => {
      const dbStatus = await connectDatabase();
      if (!dbStatus.connected) {
        throw new Error(dbStatus.lastError || 'Failed to connect to MongoDB');
      }
      await Promise.all([getOrCreateSettings(), ensureDefaultMasterData()]);
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

module.exports = async (req, res) => {
  try {
    const parsed = new URL(req.url, 'http://localhost');
    const rewrittenPath = parsed.searchParams.get('__path');
    if (rewrittenPath !== null) {
      parsed.searchParams.delete('__path');
      const qs = parsed.searchParams.toString();
      req.url = `/api/${rewrittenPath}${qs ? `?${qs}` : ''}`;
    }
    await ensureReady();
  } catch (err) {
    console.error('[Vercel API Init Error]', err.message);
  }
  return app(req, res);
};

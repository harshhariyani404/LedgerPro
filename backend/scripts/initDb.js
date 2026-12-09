require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const { connectDatabase, disconnectDatabase } = require('../src/config/db');
const Admin = require('../src/models/Admin');
const Client = require('../src/models/Client');
const Partner = require('../src/models/Partner');
const Record = require('../src/models/Record');
const MasterData = require('../src/models/MasterData');
const ApplicationSettings = require('../src/models/ApplicationSettings');
const ActivityLog = require('../src/models/ActivityLog');
const Settlement = require('../src/models/Settlement');
const { getOrCreateSettings } = require('../src/services/settingsService');
const { ensureDefaultMasterData } = require('../src/services/masterDataService');

async function initDatabase() {
  console.log('Connecting to MongoDB...');
  const status = await connectDatabase();
  if (!status.connected) {
    console.error('Failed to connect to MongoDB:', status.lastError);
    process.exit(1);
  }

  console.log(`Connected to MongoDB (${status.host}/${status.dbName}). Syncing indexes...`);
  await Promise.all([
    Admin.syncIndexes(),
    Client.syncIndexes(),
    Partner.syncIndexes(),
    Record.syncIndexes(),
    MasterData.syncIndexes(),
    ApplicationSettings.syncIndexes(),
    ActivityLog.syncIndexes(),
    Settlement.syncIndexes(),
  ]);

  await getOrCreateSettings();
  const seededMaster = await ensureDefaultMasterData();
  console.log('Indexes synced.', seededMaster ? 'Default master data seeded.' : 'Master data already present.');

  const adminCount = await Admin.countDocuments();
  console.log(
    adminCount === 0
      ? 'No Admin account found yet. Launch the app to complete First-Time Admin Setup.'
      : `Admin account configured (${adminCount}).`
  );

  await disconnectDatabase();
  console.log('Database initialization complete.');
}

initDatabase().catch((err) => {
  console.error('Database initialization failed:', err);
  process.exit(1);
});

const mongoose = require('mongoose');
const env = require('./env');

const dbState = {
  connected: false,
  connecting: false,
  lastError: null,
  lastConnectedAt: null,
  host: null,
  dbName: null,
};

mongoose.set('strictQuery', true);

function attachListeners() {
  if (mongoose.connection.listenerCount('connected') > 0) return;

  mongoose.connection.on('connected', () => {
    dbState.connected = true;
    dbState.connecting = false;
    dbState.lastError = null;
    dbState.lastConnectedAt = new Date();
    dbState.host = mongoose.connection.host || null;
    dbState.dbName = mongoose.connection.name || null;
  });

  mongoose.connection.on('disconnected', () => {
    dbState.connected = false;
    dbState.connecting = false;
  });

  mongoose.connection.on('error', (err) => {
    dbState.connected = false;
    dbState.connecting = false;
    dbState.lastError = err ? err.message : 'MongoDB connection error';
  });
}

let connectPromise = null;

async function connectDatabase(customUri) {
  const uri = customUri || env.mongodbUri;
  attachListeners();

  if (mongoose.connection.readyState === 1) {
    dbState.connected = true;
    return getDatabaseStatus();
  }

  if (connectPromise && !customUri) {
    return connectPromise;
  }

  dbState.connecting = true;
  const runConnect = (async () => {
    try {
      await mongoose.connect(uri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 15000,
        socketTimeoutMS: 45000,
      });
      dbState.connected = true;
      dbState.connecting = false;
      dbState.lastError = null;
      dbState.lastConnectedAt = new Date();
      dbState.host = mongoose.connection.host || null;
      dbState.dbName = mongoose.connection.name || null;
    } catch (err) {
      dbState.connected = false;
      dbState.connecting = false;
      dbState.lastError = err ? err.message : 'Failed to connect to MongoDB';
    } finally {
      connectPromise = null;
    }
    return getDatabaseStatus();
  })();

  if (!customUri) {
    connectPromise = runConnect;
  }
  return runConnect;
}

async function reconnectDatabase(newUri) {
  connectPromise = null;
  try {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  } catch {
    // ignore disconnect errors
  }
  return connectDatabase(newUri);
}

async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  dbState.connected = false;
}

function getDatabaseStatus() {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  return {
    connected: mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState,
    stateLabel: states[mongoose.connection.readyState] || 'unknown',
    host: dbState.host,
    dbName: dbState.dbName,
    lastConnectedAt: dbState.lastConnectedAt,
    lastError: dbState.lastError,
  };
}

module.exports = {
  connectDatabase,
  reconnectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
};

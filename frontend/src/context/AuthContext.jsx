import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, initializeApiClient, persistToken, getApiErrorMessage } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [loading, setLoading] = useState(true);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [admin, setAdmin] = useState(null);
  const [dbStatus, setDbStatus] = useState({ connected: true, stateLabel: 'checking', lastError: null });
  const [electronDbConfig, setElectronDbConfig] = useState(null);
  const [switchingDb, setSwitchingDb] = useState(false);

  const checkHealth = useCallback(async () => {
    try {
      const res = await api.get('/health');
      const db = res.data?.database || { connected: false, stateLabel: 'unknown' };
      setDbStatus(db);
      return db;
    } catch (err) {
      const fallback = {
        connected: false,
        stateLabel: 'disconnected',
        lastError: getApiErrorMessage(err, 'Backend service unreachable'),
      };
      setDbStatus(fallback);
      return fallback;
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const { token } = await initializeApiClient();
      if (window.electronAPI?.getDbConfigStatus) {
        try {
          const cfg = await window.electronAPI.getDbConfigStatus();
          setElectronDbConfig(cfg);
          if (!cfg?.dbSetupCompleted) {
            setDbStatus({ connected: false, stateLabel: 'setup_required', lastError: null });
            setLoading(false);
            return;
          }
        } catch {
          // ignore ipc config probe error
        }
      }
      const db = await checkHealth();
      if (!db.connected) {
        setLoading(false);
        return;
      }

      const setupRes = await api.get('/auth/setup-status');
      const adminExists = Boolean(setupRes.data?.data?.hasAdmin);
      setHasAdmin(adminExists);

      if (adminExists && token) {
        try {
          const meRes = await api.get('/auth/me');
          setAdmin(meRes.data?.data?.admin || null);
        } catch {
          await persistToken(null);
          setAdmin(null);
        }
      } else {
        setAdmin(null);
      }
    } catch {
      // keep safe state
    } finally {
      setLoading(false);
    }
  }, [checkHealth]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    const onUnauthorized = async () => {
      await persistToken(null);
      setAdmin(null);
    };
    window.addEventListener('ledgerpro:unauthorized', onUnauthorized);
    return () => window.removeEventListener('ledgerpro:unauthorized', onUnauthorized);
  }, []);

  const setupFirstAdmin = async (payload) => {
    const res = await api.post('/auth/setup', payload);
    const { token, admin: createdAdmin } = res.data.data;
    await persistToken(token);
    setHasAdmin(true);
    setAdmin(createdAdmin);
    return createdAdmin;
  };

  const login = async (identifier, password) => {
    const res = await api.post('/auth/login', { identifier, password });
    const { token, admin: loggedInAdmin } = res.data.data;
    await persistToken(token);
    setAdmin(loggedInAdmin);
    return loggedInAdmin;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore logout error if token already expired
    }
    await persistToken(null);
    setAdmin(null);
  };

  const reconnectDb = async () => {
    const res = await api.post('/health/reconnect');
    const db = res.data?.database;
    setDbStatus(db);
    if (db?.connected) {
      await bootstrap();
    }
    return db;
  };

  const configureDesktopDb = async ({ mode, uri }) => {
    if (!window.electronAPI?.configureDbConnection) {
      return { ok: false, error: 'Desktop database configuration is unavailable.' };
    }
    const res = await window.electronAPI.configureDbConnection({ mode, uri });
    if (res?.ok) {
      await persistToken(null);
      setAdmin(null);
      setElectronDbConfig((prev) => ({
        ...(prev || {}),
        maskedUri: res.maskedUri,
        dbMode: res.dbMode,
        dbSetupCompleted: true,
        localMongoInstalled: res.localMongoInstalled,
      }));
      setSwitchingDb(false);
      await bootstrap();
    } else if (res) {
      setElectronDbConfig((prev) => ({
        ...(prev || {}),
        localMongoInstalled: res.localMongoInstalled ?? prev?.localMongoInstalled,
      }));
    }
    return res;
  };

  return (
    <AuthContext.Provider
      value={{
        loading,
        hasAdmin,
        admin,
        isAuthenticated: Boolean(admin),
        dbStatus,
        electronDbConfig,
        switchingDb,
        openDbSetupScreen: () => setSwitchingDb(true),
        closeDbSetupScreen: () => setSwitchingDb(false),
        configureDesktopDb,
        checkHealth,
        reconnectDb,
        setupFirstAdmin,
        login,
        logout,
        refreshAuth: bootstrap,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { useAuth } from './AuthContext';
import { useTheme } from './ThemeContext';

const SettingsContext = createContext(null);

const FALLBACK_SETTINGS = {
  appName: 'LedgerPro Account Manager',
  companyName: 'LedgerPro Financial Systems',
  currencySymbol: '₹',
  numberFormat: 'en-IN',
  dateFormat: 'DD/MM/YYYY',
  defaultSharePercentage: 100,
  defaultShareLabel: 'OUR SHARE',
  availableShareLabels: ['OUR SHARE', 'FINAL LENA / DENA', 'NET SHARE'],
  calculationConfig: {
    finalPointsFormula: 'AVAILABLE_MINUS_CREDIT',
    roundingMode: 'HALF_UP',
    decimalPlaces: 2,
    allowNegativeFinalPoints: true,
  },
  theme: 'light',
  tablePreferences: {
    defaultPageSize: 25,
    visibleColumns: [
      'startDate',
      'username',
      'type',
      'accountType',
      'site',
      'totalCredit',
      'availablePoints',
      'finalPoints',
      'ourSharePercentage',
      'ourShareAmount',
      'remark',
    ],
  },
  backupSettings: {
    reminderEnabled: true,
    reminderIntervalDays: 7,
    lastBackupAt: null,
  },
};

export function SettingsProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const { setTheme } = useTheme();
  const [settings, setSettings] = useState(FALLBACK_SETTINGS);
  const [masterData, setMasterData] = useState([]);
  const [loadingSettings, setLoadingSettings] = useState(false);

  const loadSettingsAndMasterData = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingSettings(true);
    try {
      const [settingsRes, masterRes] = await Promise.all([
        api.get('/settings'),
        api.get('/master-data'),
      ]);
      if (settingsRes.data?.data) {
        setSettings(settingsRes.data.data);
        if (settingsRes.data.data.theme) {
          setTheme(settingsRes.data.data.theme);
        }
      }
      if (Array.isArray(masterRes.data?.data)) {
        setMasterData(masterRes.data.data);
      }
    } catch {
      // handled gracefully
    } finally {
      setLoadingSettings(false);
    }
  }, [isAuthenticated, setTheme]);

  useEffect(() => {
    loadSettingsAndMasterData();
  }, [loadSettingsAndMasterData]);

  const updateSettings = async (updates) => {
    const res = await api.put('/settings', updates);
    const updated = res.data.data;
    setSettings(updated);
    if (updated.theme) {
      setTheme(updated.theme);
    }
    return updated;
  };

  const refreshMasterData = async () => {
    const res = await api.get('/master-data');
    setMasterData(res.data.data || []);
    return res.data.data || [];
  };

  const getMasterOptions = (category, { activeOnly = true } = {}) =>
    masterData
      .filter((item) => item.category === category && (!activeOnly || item.isActive))
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  return (
    <SettingsContext.Provider
      value={{
        settings,
        masterData,
        loadingSettings,
        updateSettings,
        refreshSettings: loadSettingsAndMasterData,
        refreshMasterData,
        getMasterOptions,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}

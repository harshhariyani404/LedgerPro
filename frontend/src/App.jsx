import React, { useState } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SettingsProvider } from './context/SettingsContext';
import { ToastProvider } from './context/ToastContext';
import LoadingSpinner from './components/common/LoadingSpinner';
import DbDisconnectedScreen from './components/common/DbDisconnectedScreen';
import DbSetupScreen from './components/common/DbSetupScreen';
import AppShell from './components/layout/AppShell';
import LoginPage from './pages/LoginPage';
import SetupAdminPage from './pages/SetupAdminPage';
import RecordsPage from './pages/RecordsPage';
import ClientsAndPartnersPage from './pages/ClientsAndPartnersPage';
import SettlementsPage from './pages/SettlementsPage';
import BonusPage from './pages/BonusPage';
import ReportsPage from './pages/ReportsPage';
import SettingsHubPage from './pages/SettingsHubPage';

function MainRouter() {
  const { loading, dbStatus, electronDbConfig, switchingDb, hasAdmin, isAuthenticated } = useAuth();
  const [activePage, setActivePage] = useState('dashboard');
  const [globalSearch, setGlobalSearch] = useState('');
  const [clientsTab, setClientsTab] = useState('clients');
  const [settingsTab, setSettingsTab] = useState('general');

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F0FFF0] dark:bg-[#091510]">
        <LoadingSpinner label="Loading workspace..." />
      </div>
    );
  }

  const needsInitialDbSetup =
    Boolean(window.electronAPI?.configureDbConnection) &&
    electronDbConfig &&
    !electronDbConfig.dbSetupCompleted;

  if (switchingDb || needsInitialDbSetup) {
    return <DbSetupScreen allowCancel={switchingDb && Boolean(dbStatus?.connected)} />;
  }

  if (!dbStatus?.connected) {
    return <DbDisconnectedScreen />;
  }

  if (!hasAdmin) {
    return <SetupAdminPage />;
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const handleNavigate = (page, options = {}) => {
    if (page === 'partners') {
      setActivePage('clients');
      setClientsTab('partners');
      return;
    }
    if (page === 'master-data') {
      setActivePage('settings');
      setSettingsTab('master-data');
      return;
    }
    if (page === 'activity-logs') {
      setActivePage('settings');
      setSettingsTab('activity-logs');
      return;
    }
    setActivePage(page);
    if (page === 'clients' && options.tab) setClientsTab(options.tab);
    if (page === 'settings' && options.tab) setSettingsTab(options.tab);
  };

  const handleGlobalSearch = (query) => {
    setGlobalSearch(query);
    setActivePage('dashboard');
  };

  return (
    <AppShell
      activePage={activePage}
      onNavigate={handleNavigate}
      globalSearch={globalSearch}
      onGlobalSearch={handleGlobalSearch}
    >
      {(activePage === 'dashboard' || activePage === 'records') && (
        <RecordsPage initialSearch={globalSearch} />
      )}
      {activePage === 'clients' && (
        <ClientsAndPartnersPage initialTab={clientsTab} onTabChange={setClientsTab} />
      )}
      {activePage === 'settlements' && <SettlementsPage />}
      {activePage === 'bonuses' && <BonusPage />}
      {activePage === 'reports' && <ReportsPage />}
      {activePage === 'settings' && (
        <SettingsHubPage initialTab={settingsTab} onTabChange={setSettingsTab} />
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <SettingsProvider>
            <MainRouter />
          </SettingsProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

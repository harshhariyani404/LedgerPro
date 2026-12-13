import React, { useState } from 'react';
import { Search, Sun, Moon, LogOut, AlertTriangle, UserCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useSettings } from '../../context/SettingsContext';

const PAGE_TITLES = {
  dashboard: {
    title: 'Active Accounts',
    subtitle: 'One row per user — tokens given, current balance, partner splits & instant settlement',
  },
  records: {
    title: 'Active Accounts',
    subtitle: 'One row per user — tokens given, current balance, partner splits & instant settlement',
  },
  clients: { title: 'Clients & Partners', subtitle: 'Client defaults, partner splits & ledgers' },
  settlements: { title: 'Settlements', subtitle: 'Lena / Dena balances, methods & settlement history' },
  bonuses: { title: 'Bonus', subtitle: 'Manual record of bonuses given by partners to clients (display only)' },
  reports: { title: 'Reports', subtitle: 'Summaries & Excel, CSV, PDF exports' },
  settings: { title: 'Settings', subtitle: 'Master data, rules, backups & security' },
};

export default function TopNav({ activePage, globalSearch, onGlobalSearch, onNavigate }) {
  const { theme, toggleTheme } = useTheme();
  const { admin, logout } = useAuth();
  const { settings } = useSettings();
  const [searchInput, setSearchInput] = useState(globalSearch || '');

  const meta = PAGE_TITLES[activePage] || PAGE_TITLES.dashboard;

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    onGlobalSearch(searchInput.trim());
  };

  const isBackupOverdue = (() => {
    const cfg = settings?.backupSettings;
    if (!cfg?.reminderEnabled) return false;
    if (!cfg.lastBackupAt) return true;
    const diffDays = (Date.now() - new Date(cfg.lastBackupAt).getTime()) / (1000 * 60 * 60 * 24);
    return diffDays >= (cfg.reminderIntervalDays || 7);
  })();

  return (
    <header className="no-print h-16 shrink-0 bg-white dark:bg-[#0F2419] border-b border-[#8FBC8F]/35 dark:border-[#1E3A2B] px-6 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-base font-bold text-[#2E8B57] dark:text-white truncate">{meta.title}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
          {meta.subtitle}
        </p>
      </div>

      <div className="flex items-center gap-2.5">
        <form onSubmit={handleSearchSubmit} className="relative hidden md:block">
          <Search className="w-3.5 h-3.5 text-[#2E8B57]/70 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Quick search records..."
            className="w-56 lg:w-64 pl-8 pr-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 dark:border-[#244634] bg-[#F0FFF0]/70 dark:bg-[#091510] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3CB371] focus:bg-white transition-all"
          />
        </form>

        {isBackupOverdue && (
          <button
            type="button"
            onClick={() => onNavigate('settings', { tab: 'backup' })}
            className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-xs font-medium hover:bg-amber-100 transition-colors"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Backup Due
          </button>
        )}

        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          className="p-2 rounded-xl border border-[#8FBC8F]/40 dark:border-[#244634] text-[#2E8B57] dark:text-[#8FBC8F] hover:bg-[#F0FFF0] dark:hover:bg-[#173526] transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
        </button>

        <div className="flex items-center gap-2 pl-2 border-l border-[#8FBC8F]/35 dark:border-[#244634]">
          <div className="w-8 h-8 rounded-xl bg-[#F0FFF0] dark:bg-[#173526] border border-[#8FBC8F]/40 text-[#2E8B57] dark:text-[#8FBC8F] flex items-center justify-center">
            <UserCheck className="w-4 h-4" />
          </div>
          <span className="hidden lg:inline text-xs font-semibold text-slate-800 dark:text-white">
            {admin?.displayName || admin?.username || 'Admin'}
          </span>
          <button
            type="button"
            onClick={logout}
            title="Logout"
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}

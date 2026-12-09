import React, { useState, useEffect } from 'react';
import { Sliders, Calculator, SlidersHorizontal, Database, History, Lock } from 'lucide-react';
import SettingsPage from './SettingsPage';
import MasterDataPage from './MasterDataPage';
import ActivityLogsPage from './ActivityLogsPage';

const HUB_TABS = [
  { id: 'general', label: 'General', icon: Sliders },
  { id: 'calculation', label: 'Share & Rules', icon: Calculator },
  { id: 'master-data', label: 'Master Data', icon: SlidersHorizontal },
  { id: 'backup', label: 'Backup & DB', icon: Database },
  { id: 'activity-logs', label: 'Activity Logs', icon: History },
  { id: 'security', label: 'Security', icon: Lock },
];

export default function SettingsHubPage({ initialTab = 'general', onTabChange }) {
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  const switchTab = (next) => {
    setTab(next);
    onTabChange?.(next);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40 w-fit">
        {HUB_TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                active
                  ? 'bg-[#3CB371] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-[#F0FFF0] hover:text-[#2E8B57]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'master-data' ? (
        <MasterDataPage />
      ) : tab === 'activity-logs' ? (
        <ActivityLogsPage />
      ) : (
        <SettingsPage initialTab={tab} hideTabs />
      )}
    </div>
  );
}

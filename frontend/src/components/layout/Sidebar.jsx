import React from 'react';
import {
  LayoutDashboard,
  Table2,
  Users,
  Layers,
  Landmark,
  BarChart3,
  Settings,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { useAuth } from '../../context/AuthContext';

export const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'records', label: 'Records', icon: Table2 },
  { id: 'clients', label: 'Clients & Partners', icon: Users },
  { id: 'upline', label: 'Upline', icon: Layers },
  { id: 'settlements', label: 'Settlements', icon: Landmark },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function Sidebar({ activePage, onNavigate, collapsed, onToggleCollapse }) {
  const { settings } = useSettings();
  const { dbStatus } = useAuth();

  return (
    <aside
      className={`no-print flex flex-col bg-[#2E8B57] dark:bg-[#0D2117] text-white border-r border-[#257347] dark:border-[#1E3A2B] transition-all duration-200 shrink-0 select-none ${
        collapsed ? 'w-[72px]' : 'w-60'
      }`}
    >
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-white/15">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white text-[#2E8B57] flex items-center justify-center shadow-sm shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                {settings?.appName || 'LedgerPro'}
              </div>
              <div className="text-[11px] text-[#F0FFF0]/80 truncate">
                {settings?.companyName || 'Account Manager'}
              </div>
            </div>
          )}
        </div>
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all ${
                active
                  ? 'bg-white text-[#2E8B57] font-semibold shadow-sm dark:bg-[#3CB371] dark:text-white'
                  : 'text-[#F0FFF0]/85 font-medium hover:bg-white/10 hover:text-white'
              } ${collapsed ? 'justify-center px-0' : ''}`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Subtle DB Status Footer */}
      <div className="p-3 border-t border-white/15">
        <div
          className={`flex items-center gap-2 px-3 py-2 rounded-xl bg-black/15 text-[11px] text-[#F0FFF0]/90 ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              dbStatus?.connected ? 'bg-[#8FBC8F]' : 'bg-rose-400'
            }`}
          />
          {!collapsed && (
            <span className="truncate">
              {dbStatus?.connected ? `MongoDB: ${dbStatus.dbName || 'Online'}` : 'DB Offline'}
            </span>
          )}
        </div>
      </div>
    </aside>
  );
}

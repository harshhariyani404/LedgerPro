import React, { useState, useEffect } from 'react';
import {
  Save,
  Calculator,
  Database,
  Lock,
  Download,
  Upload,
  Sliders,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { api, downloadAuthenticatedFile, getApiErrorMessage, persistToken } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime, sanitizeNumberInput } from '../utils/formatters';
import ConfirmDialog from '../components/common/ConfirmDialog';

const TABS = [
  { id: 'general', label: 'General & Format', icon: Sliders },
  { id: 'calculation', label: 'Share & Calculation', icon: Calculator },
  { id: 'backup', label: 'Backup & Database', icon: Database },
  { id: 'security', label: 'Admin Security', icon: Lock },
];

export default function SettingsPage({ initialTab = 'general', hideTabs = false }) {
  const { settings, updateSettings, refreshSettings } = useSettings();
  const { dbStatus, reconnectDb } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState(initialTab);
  const [form, setForm] = useState(settings);
  const [customLabel, setCustomLabel] = useState('');
  const [saving, setSaving] = useState(false);

  // Backup state
  const [backupFile, setBackupFile] = useState(null);
  const [restoreMode, setRestoreMode] = useState('merge');
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [dbConfigInfo, setDbConfigInfo] = useState(null);
  const [newMongoUri, setNewMongoUri] = useState('');

  // Password state
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [changingPw, setChangingPw] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (window.electronAPI?.getDbConfigStatus) {
      window.electronAPI.getDbConfigStatus().then(setDbConfigInfo).catch(() => {});
    }
  }, []);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateSettings({
        appName: form.appName,
        companyName: form.companyName,
        currencySymbol: form.currencySymbol,
        numberFormat: form.numberFormat,
        dateFormat: form.dateFormat,
        defaultSharePercentage: Number(form.defaultSharePercentage),
        defaultShareLabel: form.defaultShareLabel,
        availableShareLabels: form.availableShareLabels,
        calculationConfig: {
          ...form.calculationConfig,
          decimalPlaces:
            form.calculationConfig?.decimalPlaces === '' || form.calculationConfig?.decimalPlaces === undefined
              ? 2
              : Number(form.calculationConfig.decimalPlaces),
        },
        theme: form.theme,
        tablePreferences: form.tablePreferences,
        backupSettings: {
          reminderEnabled: form.backupSettings?.reminderEnabled,
          reminderIntervalDays: Number(form.backupSettings?.reminderIntervalDays || 7),
        },
      });
      toast.success('Application settings saved.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save settings.'));
    } finally {
      setSaving(false);
    }
  };

  const handleAddShareLabel = () => {
    const trimmed = customLabel.trim().toUpperCase();
    if (!trimmed) return;
    const existing = form.availableShareLabels || [];
    if (!existing.includes(trimmed)) {
      setForm((prev) => ({
        ...prev,
        availableShareLabels: [...existing, trimmed],
        defaultShareLabel: trimmed,
      }));
    } else {
      setForm((prev) => ({ ...prev, defaultShareLabel: trimmed }));
    }
    setCustomLabel('');
  };

  const handleExportBackup = async () => {
    try {
      await downloadAuthenticatedFile('/backups/export', {}, `ledgerpro-backup-${Date.now()}.json`);
      await refreshSettings();
      toast.success('Full MongoDB backup downloaded successfully.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Backup export failed.'));
    }
  };

  const executeRestore = async (confirmReplace = false) => {
    if (!backupFile) return;
    setRestoring(true);
    try {
      const fd = new FormData();
      fd.append('file', backupFile);
      fd.append('mode', restoreMode);
      fd.append('confirmReplace', String(confirmReplace));
      const res = await api.post('/backups/restore', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const stats = res.data?.data;
      toast.success(
        `Restore complete (${stats.mode}): ${stats.inserted.records} record(s) & ${stats.inserted.clients} client(s) restored.`
      );
      setBackupFile(null);
      setConfirmReplaceOpen(false);
      await refreshSettings();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Backup restore failed.'));
    } finally {
      setRestoring(false);
    }
  };

  const handleRestoreClick = () => {
    if (!backupFile) return;
    if (restoreMode === 'replace') {
      setConfirmReplaceOpen(true);
    } else {
      executeRestore(false);
    }
  };

  const handleUpdateMongoUri = async (e) => {
    e.preventDefault();
    if (!window.electronAPI?.updateMongoUri || !newMongoUri.trim()) return;
    const res = await window.electronAPI.updateMongoUri(newMongoUri.trim());
    if (res.ok) {
      toast.success('MongoDB URI updated and connected!');
      setDbConfigInfo((prev) => ({ ...prev, maskedUri: res.maskedUri }));
      setNewMongoUri('');
      await reconnectDb();
    } else {
      toast.error(res.error || 'Failed to connect with updated MongoDB URI.');
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (pwForm.newPassword.length < 8) {
      toast.error('New password must be at least 8 characters.');
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    setChangingPw(true);
    try {
      const res = await api.post('/auth/change-password', {
        currentPassword: pwForm.currentPassword,
        newPassword: pwForm.newPassword,
      });
      if (res.data?.data?.token) {
        await persistToken(res.data.data.token);
      }
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success('Admin password updated successfully.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to change password.'));
    } finally {
      setChangingPw(false);
    }
  };

  return (
    <div className="space-y-6">
      {!hideTabs && (
        <div className="flex flex-wrap gap-2">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
                  active
                    ? 'bg-[#3CB371] text-white shadow-sm'
                    : 'bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40 text-slate-600 dark:text-slate-300 hover:bg-[#F0FFF0]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      {tab === 'general' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-5 max-w-3xl"
        >
          <h2 className="text-base font-bold">Application & Formatting Preferences</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Application Name</label>
              <input
                type="text"
                value={form.appName || ''}
                onChange={(e) => setForm({ ...form, appName: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Company Name</label>
              <input
                type="text"
                value={form.companyName || ''}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Currency Symbol</label>
              <input
                type="text"
                value={form.currencySymbol || '₹'}
                onChange={(e) => setForm({ ...form, currencySymbol: e.target.value })}
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Number Formatting</label>
              <select
                value={form.numberFormat || 'en-IN'}
                onChange={(e) => setForm({ ...form, numberFormat: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="en-IN">Indian (1,04,500)</option>
                <option value="en-US">International (104,500)</option>
                <option value="plain">Plain (104500)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Date Format</label>
              <select
                value={form.dateFormat || 'DD/MM/YYYY'}
                onChange={(e) => setForm({ ...form, dateFormat: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Default Table Page Size</label>
              <select
                value={form.tablePreferences?.defaultPageSize || 25}
                onChange={(e) =>
                  setForm({
                    ...form,
                    tablePreferences: {
                      ...form.tablePreferences,
                      defaultPageSize: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {[10, 25, 50, 100].map((sz) => (
                  <option key={sz} value={sz}>
                    {sz} rows per page
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Default Theme</label>
              <select
                value={form.theme || 'light'}
                onChange={(e) => setForm({ ...form, theme: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="light">Light Mode</option>
                <option value="dark">Dark Mode</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Backup Reminder Interval (Days)</label>
              <input
                type="text"
                inputMode="numeric"
                value={form.backupSettings?.reminderIntervalDays ?? 7}
                onChange={(e) => {
                  const cleaned = sanitizeNumberInput(e.target.value, {
                    allowNegative: false,
                    allowDecimal: false,
                  });
                  setForm({
                    ...form,
                    backupSettings: {
                      ...form.backupSettings,
                      reminderIntervalDays: cleaned === '' ? '' : Number(cleaned),
                    },
                  });
                }}
                className="w-full px-3.5 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save General Settings'}
          </button>
        </form>
      )}

      {tab === 'calculation' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-5 max-w-3xl"
        >
          <div>
            <h2 className="text-base font-bold">Share & Calculation Engine Configuration</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes apply to future calculations while preserving historical snapshots on saved records.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Default Share Percentage (%)</label>
              <input
                type="text"
                inputMode="decimal"
                value={form.defaultSharePercentage ?? 100}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultSharePercentage: sanitizeNumberInput(e.target.value, { allowNegative: false }),
                  })
                }
                className="w-full px-3.5 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Active Share Display Label</label>
              <select
                value={form.defaultShareLabel || 'OUR SHARE'}
                onChange={(e) => setForm({ ...form, defaultShareLabel: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {(form.availableShareLabels || ['OUR SHARE', 'FINAL LEN / DEN', 'NET SHARE']).map((lbl) => (
                  <option key={lbl} value={lbl}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label className="block text-xs font-semibold mb-1">Add Custom Share Label</label>
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="e.g., COMPANY SHARE or PARTNER NET"
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <button
              type="button"
              onClick={handleAddShareLabel}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
            >
              Add Label
            </button>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Final Points Formula</label>
              <select
                value={form.calculationConfig?.finalPointsFormula || 'AVAILABLE_MINUS_CREDIT'}
                onChange={(e) =>
                  setForm({
                    ...form,
                    calculationConfig: {
                      ...form.calculationConfig,
                      finalPointsFormula: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="AVAILABLE_MINUS_CREDIT">Available Points - Total Credit</option>
                <option value="CREDIT_MINUS_AVAILABLE">Total Credit - Available Points</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Rounding Mode</label>
              <select
                value={form.calculationConfig?.roundingMode || 'HALF_UP'}
                onChange={(e) =>
                  setForm({
                    ...form,
                    calculationConfig: {
                      ...form.calculationConfig,
                      roundingMode: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="HALF_UP">Standard Half-Up</option>
                <option value="FLOOR">Round Down (Floor)</option>
                <option value="CEIL">Round Up (Ceil)</option>
                <option value="NONE">No Rounding</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Decimal Places</label>
              <input
                type="text"
                inputMode="numeric"
                value={form.calculationConfig?.decimalPlaces ?? 2}
                onChange={(e) => {
                  const cleaned = sanitizeNumberInput(e.target.value, {
                    allowNegative: false,
                    allowDecimal: false,
                  });
                  setForm({
                    ...form,
                    calculationConfig: {
                      ...form.calculationConfig,
                      decimalPlaces: cleaned === '' ? '' : Number(cleaned),
                    },
                  });
                }}
                className="w-full px-3.5 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Partner Share Base</label>
              <select
                value={form.calculationConfig?.partnerShareBase || 'OUR_SHARE_AMOUNT'}
                onChange={(e) =>
                  setForm({
                    ...form,
                    calculationConfig: {
                      ...form.calculationConfig,
                      partnerShareBase: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="OUR_SHARE_AMOUNT">Percentage of Our Share Amount</option>
                <option value="FINAL_POINTS">Percentage of Final Points</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Pay / Take (Len / Den) Convention</label>
              <select
                value={form.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT'}
                onChange={(e) =>
                  setForm({
                    ...form,
                    calculationConfig: {
                      ...form.calculationConfig,
                      payTakeConvention: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="POSITIVE_PAY_TO_CLIENT">Positive = Pay to Client / Negative = Take from Client</option>
                <option value="POSITIVE_TAKE_FROM_CLIENT">Positive = Take from Client / Negative = Pay to Client</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.calculationConfig?.allowNegativeFinalPoints !== false}
              onChange={(e) =>
                setForm({
                  ...form,
                  calculationConfig: {
                    ...form.calculationConfig,
                    allowNegativeFinalPoints: e.target.checked,
                  },
                })
              }
              className="rounded border-slate-300 text-blue-600"
            />
            Allow negative Final Points (recommended for loss/debit settlements)
          </label>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Calculation & Share Rules'}
          </button>
        </form>
      )}

      {tab === 'backup' && (
        <div className="space-y-6 max-w-3xl">
          {/* Backup Export & Restore */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold">Database Backup & Restore</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Last backup:{' '}
                  {settings?.backupSettings?.lastBackupAt
                    ? formatDateTime(settings.backupSettings.lastBackupAt, settings.dateFormat)
                    : 'Never created'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportBackup}
                className="px-4 py-2.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Download Full Backup (.json)
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-bold">Restore from Backup File</h3>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => setBackupFile(e.target.files?.[0] || null)}
                  className="text-xs"
                />
                <select
                  value={restoreMode}
                  onChange={(e) => setRestoreMode(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="merge">Safe Merge (Skip Existing IDs)</option>
                  <option value="replace">Full Replace (Requires Confirmation)</option>
                </select>
                <button
                  type="button"
                  disabled={!backupFile || restoring}
                  onClick={handleRestoreClick}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {restoring ? 'Restoring...' : 'Restore Backup'}
                </button>
              </div>
              {restoreMode === 'replace' && (
                <p className="text-xs text-rose-600 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Full Replace clears current business collections before restoring the backup.
                </p>
              )}
            </div>
          </div>

          {/* MongoDB Status */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
            <h2 className="text-base font-bold">MongoDB Connection Status</h2>
            <div className="flex items-center gap-3 text-sm">
              <CheckCircle2
                className={`w-5 h-5 ${dbStatus?.connected ? 'text-emerald-500' : 'text-rose-500'}`}
              />
              <div>
                <div className="font-semibold">
                  {dbStatus?.connected ? `Connected (${dbStatus.dbName})` : 'Disconnected'}
                </div>
                {dbConfigInfo?.maskedUri && (
                  <div className="text-xs font-mono text-slate-500">{dbConfigInfo.maskedUri}</div>
                )}
              </div>
            </div>

            {window.electronAPI?.updateMongoUri && (
              <form onSubmit={handleUpdateMongoUri} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <input
                  type="text"
                  value={newMongoUri}
                  onChange={(e) => setNewMongoUri(e.target.value)}
                  placeholder="mongodb://127.0.0.1:27017/ledgerpro_accounts"
                  className="flex-1 px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#3CB371] text-white text-xs font-semibold"
                >
                  Update & Connect
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {tab === 'security' && (
        <form
          onSubmit={handleChangePassword}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4 max-w-md"
        >
          <h2 className="text-base font-bold">Change Admin Password</h2>
          <div>
            <label className="block text-xs font-semibold mb-1">Current Password</label>
            <input
              type="password"
              required
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">New Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Confirm New Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={pwForm.confirmPassword}
              onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <button
            type="submit"
            disabled={changingPw}
            className="px-5 py-2.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold disabled:opacity-50"
          >
            {changingPw ? 'Updating Password...' : 'Update Password'}
          </button>
        </form>
      )}

      <ConfirmDialog
        open={confirmReplaceOpen}
        onClose={() => setConfirmReplaceOpen(false)}
        onConfirm={() => executeRestore(true)}
        loading={restoring}
        title="Confirm Full Database Replace"
        message="This will replace all existing Clients, Records, Master Data, Settlements, and Settings with the contents of this backup file. This cannot be undone."
        confirmText="Yes, Replace All Data"
      />
    </div>
  );
}

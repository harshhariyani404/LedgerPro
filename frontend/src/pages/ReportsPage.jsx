import React, { useState, useEffect, useCallback } from 'react';
import { Download, Printer, BarChart3, RefreshCw, CalendarRange, Users, Handshake } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency, formatDate, formatDateTime, formatNumber, toInputDateValue } from '../utils/formatters';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';
import PeriodFilterBar from '../components/common/PeriodFilterBar';

const REPORT_TYPES = [
  { id: 'daily', label: 'Daily Report' },
  { id: 'weekly', label: 'Weekly Report' },
  { id: 'monthly', label: 'Monthly Report' },
  { id: 'client', label: 'Client-Wise Report' },
  { id: 'site', label: 'Site-Wise Report' },
  { id: 'settlement', label: 'Settlement Report' },
];

export default function ReportsPage() {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();
  const siteOptions = getMasterOptions('SITE', { activeOnly: false });

  const [activeTab, setActiveTab] = useState('weeklyMonMon');
  const [weeklyReports, setWeeklyReports] = useState([]);
  const [selectedWeekKey, setSelectedWeekKey] = useState('');
  const [weeklyLoading, setWeeklyLoading] = useState(true);
  const [weeklySite, setWeeklySite] = useState('');
  const [weekPickDate, setWeekPickDate] = useState(toInputDateValue(new Date()));
  const [generatingWeek, setGeneratingWeek] = useState(false);

  const [clientOptions, setClientOptions] = useState([]);
  const [analyticsPeriodMode, setAnalyticsPeriodMode] = useState('all');
  const [params, setParams] = useState({
    reportType: 'daily',
    startDate: '',
    endDate: '',
    clientId: '',
    site: '',
  });
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchWeeklyReports = useCallback(async () => {
    setWeeklyLoading(true);
    try {
      const res = await api.get('/reports/weekly', {
        params: weeklySite ? { site: weeklySite } : {},
      });
      const list = res.data?.data || [];
      setWeeklyReports(list);
      setSelectedWeekKey((prev) =>
        prev && list.some((w) => w.weekKey === prev) ? prev : list[0]?.weekKey || ''
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load weekly reports.'));
    } finally {
      setWeeklyLoading(false);
    }
  }, [weeklySite, toast]);

  useEffect(() => {
    fetchWeeklyReports();
  }, [fetchWeeklyReports]);

  const handleGenerateWeek = async () => {
    setGeneratingWeek(true);
    try {
      const res = await api.post('/reports/weekly/generate', {
        date: weekPickDate || toInputDateValue(new Date()),
        ...(weeklySite ? { site: weeklySite } : {}),
      });
      const created = res.data?.data;
      toast.success(`Saved weekly report: ${created?.label || 'Week'}`);
      await fetchWeeklyReports();
      if (created?.weekKey) setSelectedWeekKey(created.weekKey);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to generate weekly report.'));
    } finally {
      setGeneratingWeek(false);
    }
  };

  const handleExportWeeklyExcel = async (weekKey) => {
    if (!weekKey) return;
    try {
      await downloadAuthenticatedFile(
        `/reports/weekly/${weekKey}/export`,
        weeklySite ? { site: weeklySite } : {},
        `weekly-report-${weekKey}.xlsx`
      );
      toast.success('Weekly report Excel exported.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export weekly report.'));
    }
  };

  useEffect(() => {
    api
      .get('/clients/options', { params: { includeInactive: 'true' } })
      .then((res) => setClientOptions(res.data?.data || []))
      .catch(() => {});
  }, []);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const cleanParams = {};
      Object.entries(params).forEach(([k, v]) => {
        if (v) cleanParams[k] = v;
      });
      const res = await api.get('/reports', { params: cleanParams });
      setReport(res.data?.data || null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to generate report.'));
    } finally {
      setLoading(false);
    }
  }, [params, toast]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handleExport = async (format) => {
    try {
      const cleanParams = { format };
      Object.entries(params).forEach(([k, v]) => {
        if (v) cleanParams[k] = v;
      });
      await downloadAuthenticatedFile(
        '/reports/export',
        cleanParams,
        `${params.reportType}-report.${format}`
      );
      toast.success(`Exported ${params.reportType} report as ${format.toUpperCase()}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export report.'));
    }
  };

  const handlePrint = async () => {
    if (window.electronAPI?.printWindow) {
      await window.electronAPI.printWindow();
    } else {
      window.print();
    }
  };

  const rows = report?.rows || [];
  const totals = report?.totals || {};
  const selectedWeek = weeklyReports.find((w) => w.weekKey === selectedWeekKey) || weeklyReports[0] || null;
  const wSum = selectedWeek?.summary || {};
  const wClients = selectedWeek?.clientBreakdown || [];
  const wPartners = selectedWeek?.partnerBreakdown || [];
  const wSettlements = selectedWeek?.settlements || [];
  const wMethods = selectedWeek?.paymentMethodBreakdown || [];

  return (
    <div className="space-y-5">
      {/* Top Mode Switcher */}
      <div className="no-print inline-flex p-1 rounded-2xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40">
        <button
          type="button"
          onClick={() => setActiveTab('weeklyMonMon')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            activeTab === 'weeklyMonMon'
              ? 'bg-[#3CB371] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-[#2E8B57]'
          }`}
        >
          <CalendarRange className="w-3.5 h-3.5" />
          Weekly Reports (Mon–Mon)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            activeTab === 'analytics'
              ? 'bg-[#3CB371] text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:text-[#2E8B57]'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Analytics &amp; Custom Reports
        </button>
      </div>

      {activeTab === 'weeklyMonMon' ? (
        <div className="space-y-5">
          {/* Weekly Controls */}
          <div className="no-print bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={weeklySite}
                onChange={(e) => setWeeklySite(e.target.value)}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
              >
                <option value="">All Sites</option>
                {siteOptions.map((s) => (
                  <option key={s._id} value={s.label}>
                    {s.label}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-500">Pick Any Date in Week:</label>
                <input
                  type="date"
                  value={weekPickDate}
                  onChange={(e) => setWeekPickDate(e.target.value)}
                  className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
                />
              </div>
              <button
                type="button"
                disabled={generatingWeek}
                onClick={handleGenerateWeek}
                className="px-3.5 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold disabled:opacity-50"
              >
                {generatingWeek ? 'Saving...' : 'Generate / Save Week'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={fetchWeeklyReports}
                className="px-3 py-1.5 rounded-xl border border-[#8FBC8F]/45 text-xs font-semibold text-[#2E8B57] hover:bg-[#F0FFF0] flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sync All Weeks
              </button>
              {selectedWeek && (
                <button
                  type="button"
                  onClick={() => handleExportWeeklyExcel(selectedWeek.weekKey)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#2E8B57] hover:bg-[#257347] text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Export Week Excel
                </button>
              )}
              <button
                type="button"
                onClick={handlePrint}
                className="px-3 py-1.5 rounded-xl border border-[#8FBC8F]/45 text-xs font-semibold hover:bg-[#F0FFF0] flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
            </div>
          </div>

          {weeklyLoading ? (
            <LoadingSpinner label="Syncing Monday-to-Monday stored weekly reports..." />
          ) : weeklyReports.length === 0 ? (
            <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35">
              <EmptyState
                icon={CalendarRange}
                title="No weekly reports stored yet"
                description="Pick a date above and click Generate / Save Week to store a Monday-to-Monday snapshot."
              />
            </div>
          ) : (
            <>
              {/* Stored Weekly Dates Strip */}
              <div className="no-print flex gap-2.5 overflow-x-auto pb-1">
                {weeklyReports.map((w) => {
                  const active = w.weekKey === selectedWeek?.weekKey;
                  const pNet = Number(w.summary?.totalPartnerNetEarned || 0);
                  return (
                    <button
                      key={w.weekKey}
                      type="button"
                      onClick={() => setSelectedWeekKey(w.weekKey)}
                      className={`shrink-0 text-left px-3.5 py-2.5 rounded-2xl border transition-all ${
                        active
                          ? 'bg-[#2E8B57] text-white border-[#2E8B57] shadow-sm'
                          : 'bg-white dark:bg-[#0F2419] border-[#8FBC8F]/35 hover:border-[#3CB371]'
                      }`}
                    >
                      <div className="text-xs font-bold">{w.label}</div>
                      <div
                        className={`text-[11px] mt-0.5 tabular-nums ${
                          active ? 'text-[#F0FFF0]/90' : 'text-slate-500'
                        }`}
                      >
                        {w.summary?.totalClients || 0} clients • Settled{' '}
                        {formatCurrency(w.summary?.totalSettledAmount || 0, settings)} • Partner Net{' '}
                        {formatCurrency(pNet, settings)}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedWeek && (
                <>
                  {/* Week Header + Timestamp */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div>
                      <h3 className="text-base font-bold text-[#2E8B57] dark:text-white">
                        {selectedWeek.label}
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Stored weekly snapshot • Last updated{' '}
                        {formatDateTime(selectedWeek.generatedAt, settings?.dateFormat)}
                      </p>
                    </div>
                    {wMethods.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {wMethods.map((pm, idx) => (
                          <span
                            key={`${pm.paymentFormat}-${pm.paymentMethod}-${idx}`}
                            className="px-2.5 py-1 rounded-xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40 text-[11px]"
                          >
                            <strong>{pm.paymentMethod}</strong> ({pm.paymentFormat}):{' '}
                            <span className="font-bold text-[#2E8B57]">
                              {formatCurrency(pm.totalAmount, settings)}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 4 Weekly KPI Cards */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4">
                      <div className="text-[11px] text-slate-400">Week Activity</div>
                      <div className="text-xl font-bold tabular-nums mt-1">
                        {wSum.totalClients || 0} Clients / {wSum.totalPartners || 0} Partners
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                        {wSum.totalRecords || 0} record(s) • CR {formatNumber(wSum.totalCredit || 0, settings)}
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4">
                      <div className="text-[11px] text-slate-400">Total Settled in Week</div>
                      <div className="text-xl font-bold tabular-nums mt-1 text-[#3CB371]">
                        {formatCurrency(wSum.totalSettledAmount || 0, settings)}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {wSum.settlementCount || 0} settlement(s)
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4">
                      <div className="text-[11px] text-slate-400">Clients Pending Lena / Dena</div>
                      <div className="text-sm font-bold tabular-nums mt-1.5 flex flex-wrap gap-2">
                        <span className="text-[#2E8B57]">
                          Lena {formatCurrency(wSum.totalLenaPending || 0, settings)}
                        </span>
                        <span className="text-amber-600">
                          Dena {formatCurrency(wSum.totalDenaPending || 0, settings)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                        Client P/L: {formatNumber(wSum.totalFinalPoints || 0, settings)}
                      </div>
                    </div>

                    <div className="bg-[#2E8B57] text-white rounded-2xl p-4 shadow-sm">
                      <div className="text-[11px] text-[#F0FFF0]/85">Partners Net Earned</div>
                      <div className="text-xl font-bold tabular-nums mt-1">
                        {formatCurrency(wSum.totalPartnerNetEarned || 0, settings)}
                      </div>
                      <div className="text-[11px] text-[#F0FFF0]/85 mt-0.5 tabular-nums">
                        Earned {formatCurrency(wSum.totalPartnerEarned || 0, settings)} • Paid{' '}
                        {formatCurrency(wSum.totalPartnerPaid || 0, settings)}
                      </div>
                    </div>
                  </div>

                  {/* Partner Earnings Table */}
                  <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[#8FBC8F]/30 flex items-center gap-2">
                      <Handshake className="w-4 h-4 text-[#2E8B57]" />
                      <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
                        Partner Earnings This Week ({wPartners.length})
                      </h4>
                    </div>
                    {wPartners.length === 0 ? (
                      <EmptyState title="No partner activity in this week" />
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                            <tr>
                              <th className="px-4 py-3 text-left">Partner</th>
                              <th className="px-4 py-3 text-right">Clients / Records</th>
                              <th className="px-4 py-3 text-right">Settled Lena (Earned)</th>
                              <th className="px-4 py-3 text-right">Settled Dena (Paid)</th>
                              <th className="px-4 py-3 text-right">Net Earned</th>
                              <th className="px-4 py-3 text-right">Pending Lena</th>
                              <th className="px-4 py-3 text-right">Pending Dena</th>
                              <th className="px-4 py-3 text-right">Inter-Partner Net</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                            {wPartners.map((p, idx) => (
                              <tr key={p.partnerId || idx} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-slate-900 dark:text-white">{p.partnerName}</div>
                                  {p.username && <div className="text-[10px] font-mono text-slate-400">{p.username}</div>}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums">
                                  {p.clientCount} / {p.recordCount}
                                </td>
                                <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#2E8B57]">
                                  {formatCurrency(p.earnedFromClients, settings)}
                                </td>
                                <td className="px-4 py-3 text-right font-semibold tabular-nums text-amber-600">
                                  {formatCurrency(p.paidToClients, settings)}
                                </td>
                                <td
                                  className={`px-4 py-3 text-right font-bold tabular-nums ${
                                    p.netEarned >= 0 ? 'text-[#2E8B57]' : 'text-rose-600'
                                  }`}
                                >
                                  {formatCurrency(p.netEarned, settings)}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums text-[#2E8B57]">
                                  {formatCurrency(p.pendingLena, settings)}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums text-amber-600">
                                  {formatCurrency(p.pendingDena, settings)}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums font-semibold">
                                  {p.interPartnerNet > 0
                                    ? `Lena ${formatCurrency(p.interPartnerNet, settings)}`
                                    : p.interPartnerNet < 0
                                    ? `Dena ${formatCurrency(Math.abs(p.interPartnerNet), settings)}`
                                    : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Per-Client Weekly Report */}
                  <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[#8FBC8F]/30 flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#2E8B57]" />
                      <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
                        Client Breakdown This Week ({wClients.length})
                      </h4>
                    </div>
                    {wClients.length === 0 ? (
                      <EmptyState title="No client records or settlements in this week" />
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                            <tr>
                              <th className="px-4 py-3 text-left">Client</th>
                              <th className="px-4 py-3 text-left">Site / Partners</th>
                              <th className="px-4 py-3 text-right">Records</th>
                              <th className="px-4 py-3 text-right">Total CR</th>
                              <th className="px-4 py-3 text-right">Current Pts</th>
                              <th className="px-4 py-3 text-right">Client (P/L)</th>
                              <th className="px-4 py-3 text-right">Settled</th>
                              <th className="px-4 py-3 text-center">Pending Lena / Dena</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                            {wClients.map((c, idx) => (
                              <tr key={c.clientId || c.username || idx} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-900 dark:text-white">{c.clientName}</span>
                                    {c.clientStatus === 'inactive' && (
                                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                                        Inactive
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400">{c.username}</div>
                                </td>
                                <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                                  <div>{c.site || '—'}</div>
                                  {c.partnersText && <div className="text-[10px] text-slate-400">{c.partnersText}</div>}
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums">{c.recordCount}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{formatNumber(c.totalCredit, settings)}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{formatNumber(c.availablePoints, settings)}</td>
                                <td
                                  className={`px-4 py-3 text-right font-semibold tabular-nums ${
                                    c.finalPoints < 0 ? 'text-rose-600' : 'text-[#2E8B57]'
                                  }`}
                                >
                                  {formatNumber(c.finalPoints, settings)}
                                </td>
                                <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#3CB371]">
                                  {formatCurrency(c.settledAmount, settings)}
                                </td>
                                <td className="px-4 py-3 text-center">
                                  {c.netDirection === 'PAY_TO_CLIENT' ? (
                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                      Dena {formatCurrency(c.netAmount, settings)}
                                    </span>
                                  ) : c.netDirection === 'TAKE_FROM_CLIENT' ? (
                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                                      Lena {formatCurrency(c.netAmount, settings)}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">Settled</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Week Settlement Entries */}
                  {wSettlements.length > 0 && (
                    <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-[#8FBC8F]/30">
                        <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
                          Settlements in This Week ({wSettlements.length})
                        </h4>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                            <tr>
                              <th className="px-4 py-3 text-left">Date</th>
                              <th className="px-4 py-3 text-left">Username</th>
                              <th className="px-4 py-3 text-center">Lena / Dena</th>
                              <th className="px-4 py-3 text-left">Method</th>
                              <th className="px-4 py-3 text-right">Amount</th>
                              <th className="px-4 py-3 text-left">Notes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                            {wSettlements.map((s, idx) => (
                              <tr key={`${s.username}-${idx}`}>
                                <td className="px-4 py-2.5 text-slate-500">
                                  {formatDate(s.settlementDate, settings?.dateFormat)}
                                </td>
                                <td className="px-4 py-2.5 font-semibold">{s.username}</td>
                                <td className="px-4 py-2.5 text-center">
                                  {s.direction === 'PAY_TO_CLIENT' ? (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                      Dena
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                                      Lena
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                                  {[s.paymentFormat, s.paymentMethod].filter(Boolean).join(' • ') || '—'}
                                </td>
                                <td className="px-4 py-2.5 text-right font-bold tabular-nums text-[#2E8B57]">
                                  {formatCurrency(s.amount, settings)}
                                </td>
                                <td className="px-4 py-2.5 text-slate-500">{s.notes || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      ) : (
        <>
      {/* Clean Controls */}
      <div className="no-print bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={params.reportType}
            onChange={(e) => setParams((p) => ({ ...p, reportType: e.target.value }))}
            className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          >
            {REPORT_TYPES.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.label}
              </option>
            ))}
          </select>
          <PeriodFilterBar
            compact
            periodMode={analyticsPeriodMode}
            startDate={params.startDate}
            endDate={params.endDate}
            site={params.site}
            showSite
            onChange={({ periodMode: nextMode, startDate, endDate, site }) => {
              setAnalyticsPeriodMode(nextMode);
              setParams((p) => ({ ...p, startDate, endDate, site }));
            }}
          />
          <select
            value={params.clientId}
            onChange={(e) => setParams((p) => ({ ...p, clientId: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          >
            <option value="">All Clients</option>
            {clientOptions.map((c) => (
              <option key={c._id} value={c._id}>
                {c.clientName}{c.status === 'inactive' ? ' (Inactive)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={fetchReport}
            className="p-2 rounded-xl border border-[#8FBC8F]/45 text-[#2E8B57] hover:bg-[#F0FFF0]"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="px-3 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="px-3 py-1.5 rounded-xl border border-[#8FBC8F]/45 text-xs font-semibold hover:bg-[#F0FFF0] flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="px-3 py-1.5 rounded-xl bg-[#2E8B57] hover:bg-[#257347] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> PDF
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="px-3 py-1.5 rounded-xl border border-[#8FBC8F]/45 text-xs font-semibold hover:bg-[#F0FFF0] flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" /> Print
          </button>
        </div>
      </div>

      {/* 4 Focused Totals Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4">
          <div className="text-[11px] text-slate-400">Final Points</div>
          <div
            className={`text-xl font-bold tabular-nums mt-1 ${
              totals.totalFinalPoints < 0 ? 'text-rose-600' : 'text-[#2E8B57]'
            }`}
          >
            {formatNumber(totals.totalFinalPoints, settings)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4">
          <div className="text-[11px] text-slate-400">{settings?.defaultShareLabel || 'Share Amount'}</div>
          <div className="text-xl font-bold tabular-nums mt-1">
            {formatCurrency(totals.totalShareAmount, settings)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4">
          <div className="text-[11px] text-slate-400">Settled Amount</div>
          <div className="text-xl font-bold tabular-nums mt-1 text-[#3CB371]">
            {formatCurrency(totals.settledAmount, settings)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4">
          <div className="text-[11px] text-slate-400">Pending Amount</div>
          <div className="text-xl font-bold tabular-nums mt-1 text-amber-600">
            {formatCurrency(totals.pendingAmount, settings)}
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner label="Generating report..." />
      ) : rows.length === 0 ? (
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35">
          <EmptyState icon={BarChart3} title="No report records" description="Adjust dates or client filter." />
        </div>
      ) : (
        <>
          <div className="no-print bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows.slice(0, 18)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#8FBC8F" strokeOpacity={0.25} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #8FBC8F',
                      backgroundColor: '#FFFFFF',
                      color: '#0f172a',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="totalShareAmount" name="Share Amount" fill="#2E8B57" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="settledAmount" name="Settled" fill="#3CB371" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="pendingAmount" name="Pending" fill="#8FBC8F" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                  <tr>
                    <th className="px-4 py-3 text-left">{report?.labelField || 'Category'}</th>
                    <th className="px-4 py-3 text-right">Records</th>
                    <th className="px-4 py-3 text-right">Deposit</th>
                    <th className="px-4 py-3 text-right">Withdraw</th>
                    <th className="px-4 py-3 text-right">Final Points</th>
                    <th className="px-4 py-3 text-right">{settings?.defaultShareLabel || 'Share'}</th>
                    <th className="px-4 py-3 text-right">Partner</th>
                    <th className="px-4 py-3 text-right">Settled</th>
                    <th className="px-4 py-3 text-right">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                  {rows.map((r) => (
                    <tr key={r.label} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                      <td className="px-4 py-3 font-semibold">{r.label}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{r.recordCount}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#2E8B57]">{formatNumber(r.totalDeposit || 0, settings)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-rose-600">{formatNumber(r.totalWithdraw || 0, settings)}</td>
                      <td className={`px-4 py-3 text-right font-semibold tabular-nums ${r.totalFinalPoints < 0 ? 'text-rose-600' : 'text-[#2E8B57]'}`}>
                        {formatNumber(r.totalFinalPoints, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">
                        {formatCurrency(r.totalShareAmount, settings)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatCurrency(r.totalPartnerShareAmount || 0, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#3CB371]">
                        {formatCurrency(r.settledAmount, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-amber-600">
                        {formatCurrency(r.pendingAmount, settings)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[#F0FFF0] dark:bg-[#142D20] font-bold border-t border-[#8FBC8F]/40">
                  <tr>
                    <td className="px-4 py-3">TOTAL</td>
                    <td className="px-4 py-3 text-right tabular-nums">{totals.recordCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#2E8B57]">{formatNumber(totals.totalDeposit || 0, settings)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-rose-600">{formatNumber(totals.totalWithdraw || 0, settings)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatNumber(totals.totalFinalPoints, settings)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(totals.totalShareAmount, settings)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(totals.totalPartnerShareAmount || 0, settings)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-[#3CB371]">{formatCurrency(totals.settledAmount, settings)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-amber-600">{formatCurrency(totals.pendingAmount, settings)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}
        </>
      )}
    </div>
  );
}

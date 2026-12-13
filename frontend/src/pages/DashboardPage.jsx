import React, { useState, useEffect, useCallback } from 'react';
import {
  TrendingUp,
  Percent,
  ArrowUpRight,
  ArrowDownLeft,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { api, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency, formatNumber, formatDate } from '../utils/formatters';
import StatusBadge from '../components/common/StatusBadge';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';

const PIE_COLORS = ['#2E8B57', '#3CB371', '#8FBC8F', '#52B788', '#74C69D', '#40916C'];

export default function DashboardPage({ onNavigate }) {
  const { settings } = useSettings();
  const toast = useToast();

  const [filters, setFilters] = useState({ startDate: '', endDate: '', clientId: '' });
  const [clientOptions, setClientOptions] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/clients/options', { params: { includeInactive: 'true' } })
      .then((res) => setClientOptions(res.data?.data || []))
      .catch(() => {});
  }, []);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filters.startDate) params.startDate = filters.startDate;
      if (filters.endDate) params.endDate = filters.endDate;
      if (filters.clientId) params.clientId = filters.clientId;
      const res = await api.get('/dashboard', { params });
      setData(res.data?.data || null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load dashboard data.'));
    } finally {
      setLoading(false);
    }
  }, [filters, toast]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const kpis = data?.kpis || {};
  const charts = data?.charts || { dailyPerformance: [], shareDistribution: [] };
  const recentTransactions = data?.recentTransactions || [];

  return (
    <div className="space-y-5">
      {/* Minimal Filter Bar */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 dark:border-[#244634] bg-[#F0FFF0]/50 dark:bg-[#091510]"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={filters.endDate}
            onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 dark:border-[#244634] bg-[#F0FFF0]/50 dark:bg-[#091510]"
          />
          <select
            value={filters.clientId}
            onChange={(e) => setFilters((f) => ({ ...f, clientId: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 dark:border-[#244634] bg-[#F0FFF0]/50 dark:bg-[#091510]"
          >
            <option value="">All Clients</option>
            {clientOptions.map((c) => (
              <option key={c._id} value={c._id}>
                {c.clientName}{c.status === 'inactive' ? ' (Inactive)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {(filters.startDate || filters.endDate || filters.clientId) && (
            <button
              type="button"
              onClick={() => setFilters({ startDate: '', endDate: '', clientId: '' })}
              className="px-3 py-1.5 text-xs font-medium rounded-xl border border-[#8FBC8F]/45 text-slate-600 dark:text-slate-300 hover:bg-[#F0FFF0] flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
          <button
            type="button"
            onClick={fetchDashboard}
            className="px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white flex items-center gap-1.5 shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {loading && !data ? (
        <LoadingSpinner label="Loading live metrics..." />
      ) : (
        <>
          {/* 4 Essential Primary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Final Points</span>
                <TrendingUp className="w-4 h-4 text-[#3CB371]" />
              </div>
              <div
                className={`text-2xl font-bold mt-2 tabular-nums ${
                  kpis.totalFinalPoints < 0 ? 'text-rose-600' : 'text-[#2E8B57] dark:text-[#8FBC8F]'
                }`}
              >
                {formatNumber(kpis.totalFinalPoints, settings)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {formatNumber(kpis.totalRecords, settings)} records • Credit {formatNumber(kpis.totalCredit, settings)}
              </div>
            </div>

            <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{settings?.defaultShareLabel || 'Our Share'}</span>
                <Percent className="w-4 h-4 text-[#2E8B57]" />
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
                {formatCurrency(kpis.totalOurShareAmount, settings)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Settled: {formatCurrency(kpis.totalSettledAmount, settings)}
              </div>
            </div>

            <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/45 dark:border-[#1E3A2B] p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Clients Dena</span>
                <ArrowUpRight className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-2 tabular-nums">
                {formatCurrency(kpis.totalToPayClient || 0, settings)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Outgoing pending dues (Dena)
              </div>
            </div>

            <div className="bg-[#2E8B57] text-white rounded-2xl p-5 shadow-sm shadow-[#2E8B57]/20">
              <div className="flex items-center justify-between text-xs font-medium text-[#F0FFF0]/85">
                <span>Clients Lena</span>
                <ArrowDownLeft className="w-4 h-4 text-[#F0FFF0]" />
              </div>
              <div className="text-2xl font-bold mt-2 tabular-nums">
                {formatCurrency(kpis.totalToTakeFromClient || 0, settings)}
              </div>
              <div className="text-[11px] text-[#F0FFF0]/80 mt-1">
                Receivables (Lena) • Partner {formatCurrency(kpis.totalPartnerShareAmount || 0, settings)}
              </div>
            </div>
          </div>

          {/* Compact Secondary Metrics Bar */}
          <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] px-5 py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-slate-400 block">Clients / Partners</span>
              <span className="font-bold text-slate-800 dark:text-white tabular-nums">
                {kpis.totalClients || 0} / {kpis.totalPartners || 0}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Deposit</span>
              <span className="font-bold text-[#2E8B57] dark:text-[#8FBC8F] tabular-nums">
                +{formatNumber(kpis.totalDeposit || 0, settings)}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Withdraw</span>
              <span className="font-bold text-rose-600 tabular-nums">
                -{formatNumber(kpis.totalWithdraw || 0, settings)}
              </span>
            </div>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <div className="xl:col-span-2 bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] p-5">
              <div className="mb-4">
                <h3 className="text-sm font-bold text-[#2E8B57] dark:text-white">
                  Performance Trend
                </h3>
                <p className="text-xs text-slate-400">Daily Final Points & Share volume</p>
              </div>
              {charts.dailyPerformance.length === 0 ? (
                <EmptyState title="No trend data yet" description="Add records to see performance trends." />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={charts.dailyPerformance}>
                      <defs>
                        <linearGradient id="mintShareGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3CB371" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="#3CB371" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="forestFinalGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#2E8B57" stopOpacity={0.2} />
                          <stop offset="95%" stopColor="#2E8B57" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#8FBC8F" strokeOpacity={0.25} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#64748b" />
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
                      <Area
                        type="monotone"
                        dataKey="finalPoints"
                        name="Final Points"
                        stroke="#2E8B57"
                        strokeWidth={2}
                        fill="url(#forestFinalGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="ourShareAmount"
                        name={settings?.defaultShareLabel || 'Our Share'}
                        stroke="#3CB371"
                        strokeWidth={2}
                        fill="url(#mintShareGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] p-5">
              <div className="mb-4">
                <h3 className="text-sm font-bold text-[#2E8B57] dark:text-white">
                  Share by Site
                </h3>
                <p className="text-xs text-slate-400">Distribution across platforms</p>
              </div>
              {charts.shareDistribution.length === 0 ? (
                <EmptyState title="No site data" description="Records grouped by site appear here." />
              ) : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={charts.shareDistribution}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="45%"
                        innerRadius={48}
                        outerRadius={78}
                        paddingAngle={3}
                      >
                        {charts.shareDistribution.map((entry, idx) => (
                          <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val) => formatCurrency(val, settings)}
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #8FBC8F',
                          backgroundColor: '#FFFFFF',
                          color: '#0f172a',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Recent Transactions */}
          <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#8FBC8F]/30 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#2E8B57] dark:text-white">
                Recent Transactions
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('records')}
                className="text-xs font-semibold text-[#3CB371] hover:text-[#2E8B57] flex items-center gap-1"
              >
                Open Records <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {recentTransactions.length === 0 ? (
              <EmptyState title="No transactions yet" description="Create your first record to get started." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase tracking-wider border-b border-[#8FBC8F]/35">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold">Date</th>
                      <th className="px-4 py-3 text-left font-semibold">Username</th>
                      <th className="px-4 py-3 text-left font-semibold">Site</th>
                      <th className="px-4 py-3 text-right font-semibold">Final Points</th>
                      <th className="px-4 py-3 text-right font-semibold">Our Share</th>
                      <th className="px-4 py-3 text-center font-semibold">Remark</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                    {recentTransactions.map((r) => (
                      <tr key={r._id} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                        <td className="px-4 py-3 text-slate-500">
                          {formatDate(r.startDate, settings?.dateFormat)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                          {r.username}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{r.site}</td>
                        <td
                          className={`px-4 py-3 text-right font-semibold tabular-nums ${
                            r.finalPoints < 0 ? 'text-rose-600' : 'text-[#2E8B57] dark:text-[#8FBC8F]'
                          }`}
                        >
                          {formatNumber(r.finalPoints, settings)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {formatCurrency(r.ourShareAmount, settings)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <StatusBadge value={r.remark} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

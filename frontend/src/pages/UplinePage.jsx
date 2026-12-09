import React, { useState, useEffect, useCallback } from 'react';
import { Layers, CheckCircle2, RotateCcw } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency, formatDate, formatNumber } from '../utils/formatters';
import StatusBadge from '../components/common/StatusBadge';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';

export default function UplinePage() {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();
  const siteOptions = getMasterOptions('SITE', { activeOnly: false });

  const [filters, setFilters] = useState({ startDate: '', endDate: '', site: '', status: '' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filters.startDate) params.startDate = filters.startDate;
      if (filters.endDate) params.endDate = filters.endDate;
      if (filters.site) params.site = filters.site;
      if (filters.status) params.status = filters.status;
      const res = await api.get('/upline/overview', { params });
      setData(res.data?.data || null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load upline ledger.'));
    } finally {
      setLoading(false);
    }
  }, [filters, toast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleToggleUplineSettlement = async (record) => {
    const nextStatus = record.uplineSettlementStatus === 'SETTLED' ? 'PENDING' : 'SETTLED';
    setUpdatingId(record._id);
    try {
      await api.post(`/upline/record/${record._id}`, {
        status: nextStatus,
        settledAmount: nextStatus === 'SETTLED' ? Math.abs(record.effectiveUplineAmount || 0) : 0,
      });
      toast.success(`Marked "${record.username}" (${record.site}) upline as ${nextStatus}.`);
      loadOverview();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update upline settlement.'));
    } finally {
      setUpdatingId(null);
    }
  };

  const totals = data?.totals || {};
  const siteBreakdown = data?.siteBreakdown || [];
  const records = data?.records || [];

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
          <div className="text-xs font-medium text-slate-500">Total Upline Share</div>
          <div className="text-2xl font-bold mt-1.5 tabular-nums text-slate-900 dark:text-white">
            {formatCurrency(totals.totalUplineAmount || 0, settings)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Settled: {formatCurrency(totals.totalSettledUpline || 0, settings)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
          <div className="text-xs font-medium text-slate-500">Need to Pay Upline</div>
          <div className="text-2xl font-bold text-amber-600 mt-1.5 tabular-nums">
            {formatCurrency(totals.totalToPayUpline || 0, settings)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Pending outgoing to upline</div>
        </div>
        <div className="bg-[#2E8B57] text-white rounded-2xl p-5 shadow-sm">
          <div className="text-xs font-medium text-[#F0FFF0]/85">Need to Receive From Upline</div>
          <div className="text-2xl font-bold mt-1.5 tabular-nums">
            {formatCurrency(totals.totalToReceiveFromUpline || 0, settings)}
          </div>
          <div className="text-[11px] text-[#F0FFF0]/80 mt-1">Pending receivable from upline</div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
          <div className="text-xs font-medium text-slate-500">Net Upline Balance</div>
          <div
            className={`text-2xl font-bold mt-1.5 tabular-nums ${
              totals.netDirection === 'PAY_TO_UPLINE'
                ? 'text-amber-600'
                : totals.netDirection === 'RECEIVE_FROM_UPLINE'
                ? 'text-[#2E8B57]'
                : 'text-slate-400'
            }`}
          >
            {totals.netDirection === 'PAY_TO_UPLINE'
              ? `Pay ${formatCurrency(totals.netAmount || 0, settings)}`
              : totals.netDirection === 'RECEIVE_FROM_UPLINE'
              ? `Get ${formatCurrency(totals.netAmount || 0, settings)}`
              : 'Settled'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{totals.totalRecords || 0} record(s)</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={filters.site}
            onChange={(e) => setFilters((f) => ({ ...f, site: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          >
            <option value="">All Sites</option>
            {siteOptions.map((s) => (
              <option key={s._id} value={s.label}>
                {s.label}
                {s.percentage !== null && s.percentage !== undefined ? ` (${s.percentage}%)` : ''}
              </option>
            ))}
          </select>
          <select
            value={filters.status}
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending Only</option>
            <option value="SETTLED">Settled Only</option>
          </select>
          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
            className="px-2.5 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          />
          <input
            type="date"
            value={filters.endDate}
            onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
            className="px-2.5 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          />
        </div>
        {(filters.site || filters.status || filters.startDate || filters.endDate) && (
          <button
            type="button"
            onClick={() => setFilters({ startDate: '', endDate: '', site: '', status: '' })}
            className="px-3 py-1.5 rounded-xl border border-[#8FBC8F]/45 text-xs font-medium hover:bg-[#F0FFF0] flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      {/* Site-wise Upline Summary */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#8FBC8F]/30 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
              Site-Wise Upline Summary
            </h3>
            <p className="text-[11px] text-slate-400">
              Configured site % in Master Data (or remaining 100% − Our Share %) applied to Final Points
            </p>
          </div>
        </div>
        {loading ? (
          <LoadingSpinner label="Calculating upline balances..." />
        ) : siteBreakdown.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No upline data yet"
            description="Set Percentage (%) on Sites in Settings → Master Data or add records to track Upline amounts."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                <tr>
                  <th className="px-4 py-3 text-left">Site</th>
                  <th className="px-4 py-3 text-right">Upline %</th>
                  <th className="px-4 py-3 text-right">Records</th>
                  <th className="px-4 py-3 text-right">Final Points</th>
                  <th className="px-4 py-3 text-right">Upline Amount</th>
                  <th className="px-4 py-3 text-right">Pay Upline</th>
                  <th className="px-4 py-3 text-right">Receive From Upline</th>
                  <th className="px-4 py-3 text-center">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                {siteBreakdown.map((sb) => (
                  <tr key={sb.site} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{sb.site}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-[#2E8B57]">
                      {sb.configuredPercentage}%
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{sb.recordCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatNumber(sb.totalFinalPoints, settings)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatCurrency(sb.totalUplineAmount, settings)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-amber-600">
                      {formatCurrency(sb.toPayUpline, settings)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#2E8B57]">
                      {formatCurrency(sb.toReceiveFromUpline, settings)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {sb.netDirection === 'PAY_TO_UPLINE' ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          Pay {formatCurrency(sb.netAmount, settings)}
                        </span>
                      ) : sb.netDirection === 'RECEIVE_FROM_UPLINE' ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                          Get {formatCurrency(sb.netAmount, settings)}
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

      {/* Record-by-Record Upline Breakdown */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#8FBC8F]/30">
          <h3 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
            Record-Level Upline Entries ({records.length})
          </h3>
        </div>
        {records.length === 0 ? (
          <EmptyState title="No upline entries match these filters" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                <tr>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Client / Username</th>
                  <th className="px-4 py-3 text-left">Site</th>
                  <th className="px-4 py-3 text-right">Final Points</th>
                  <th className="px-4 py-3 text-right">Upline %</th>
                  <th className="px-4 py-3 text-right">Upline Amount</th>
                  <th className="px-4 py-3 text-center">Pay / Receive</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                {records.map((r) => (
                  <tr key={r._id} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                    <td className="px-4 py-3 text-slate-500">
                      {formatDate(r.startDate, settings?.dateFormat)}
                    </td>
                    <td className="px-4 py-3 font-semibold">{r.username}</td>
                    <td className="px-4 py-3 font-medium">{r.site}</td>
                    <td
                      className={`px-4 py-3 text-right font-semibold tabular-nums ${
                        r.finalPoints < 0 ? 'text-rose-600' : 'text-[#2E8B57]'
                      }`}
                    >
                      {formatNumber(r.finalPoints, settings)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {r.effectiveUplinePercentage}%
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums">
                      {formatCurrency(r.effectiveUplineAmount, settings)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {r.uplinePayTake?.direction === 'PAY_TO_UPLINE' ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          Pay Upline {formatCurrency(r.uplinePayTake.amount, settings)}
                        </span>
                      ) : r.uplinePayTake?.direction === 'RECEIVE_FROM_UPLINE' ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                          Get {formatCurrency(r.uplinePayTake.amount, settings)}
                        </span>
                      ) : (
                        <span className="text-slate-400">Settled</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <StatusBadge value={r.uplineSettlementStatus || 'PENDING'} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={updatingId === r._id}
                        onClick={() => handleToggleUplineSettlement(r)}
                        className={`px-3 py-1 rounded-xl text-xs font-semibold inline-flex items-center gap-1 ${
                          r.uplineSettlementStatus === 'SETTLED'
                            ? 'border border-[#8FBC8F]/50 text-slate-600 hover:bg-[#F0FFF0]'
                            : 'bg-[#3CB371] hover:bg-[#2E8B57] text-white'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {r.uplineSettlementStatus === 'SETTLED' ? 'Reopen' : 'Settle'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

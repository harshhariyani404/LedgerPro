import React, { useState, useEffect, useCallback } from 'react';
import { Download, Printer, BarChart3, RefreshCw } from 'lucide-react';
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
import { formatCurrency, formatNumber } from '../utils/formatters';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';

const REPORT_TYPES = [
  { id: 'daily', label: 'Daily Report' },
  { id: 'weekly', label: 'Weekly Report' },
  { id: 'monthly', label: 'Monthly Report' },
  { id: 'client', label: 'Client-Wise Report' },
  { id: 'site', label: 'Site-Wise Report' },
  { id: 'settlement', label: 'Settlement Report' },
];

export default function ReportsPage() {
  const { settings } = useSettings();
  const toast = useToast();

  const [clientOptions, setClientOptions] = useState([]);
  const [params, setParams] = useState({
    reportType: 'daily',
    startDate: '',
    endDate: '',
    clientId: '',
  });
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/clients/options')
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

  return (
    <div className="space-y-5">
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
          <input
            type="date"
            value={params.startDate}
            onChange={(e) => setParams((p) => ({ ...p, startDate: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          />
          <input
            type="date"
            value={params.endDate}
            onChange={(e) => setParams((p) => ({ ...p, endDate: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          />
          <select
            value={params.clientId}
            onChange={(e) => setParams((p) => ({ ...p, clientId: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          >
            <option value="">All Clients</option>
            {clientOptions.map((c) => (
              <option key={c._id} value={c._id}>
                {c.clientName}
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
    </div>
  );
}

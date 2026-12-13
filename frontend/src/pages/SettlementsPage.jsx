import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, Clock, History, Users, Plus, Table2 } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency, formatDate, formatDateTime, formatNumber, areDifferentDates } from '../utils/formatters';
import StatusBadge from '../components/common/StatusBadge';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';
import SettlementActionModal from '../components/settlements/SettlementActionModal';
import QuickSettlementModal from '../components/settlements/QuickSettlementModal';
import PayoutSummaryDisplay from '../components/settlements/PayoutSummaryDisplay';

export default function SettlementsPage() {
  const { settings } = useSettings();
  const toast = useToast();

  const [tab, setTab] = useState('pending');
  const [filters, setFilters] = useState({ startDate: '', endDate: '' });
  const [overview, setOverview] = useState(null);
  const [allRecords, setAllRecords] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [quickClient, setQuickClient] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filters.startDate) params.startDate = filters.startDate;
      if (filters.endDate) params.endDate = filters.endDate;

      const [ovRes, allRes, histRes] = await Promise.all([
        api.get('/settlements/overview', { params }),
        api.get('/settlements', { params: { ...params, limit: 100 } }),
        api.get('/settlements/history', { params: { ...params, limit: 50 } }),
      ]);
      setOverview(ovRes.data?.data || null);
      setAllRecords(allRes.data?.data?.items || []);
      setHistory(histRes.data?.data?.items || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load settlement data.'));
    } finally {
      setLoading(false);
    }
  }, [filters, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const breakdownMap = new Map((overview?.statusBreakdown || []).map((b) => [b._id, b]));
  const settledSummary = breakdownMap.get('SETTLED') || { count: 0, settledAmount: 0 };
  const pendingRecords = overview?.pendingRecords || [];
  const clientWise = overview?.clientWise || [];
  const payTakeTotals = overview?.payTakeTotals || {
    totalToPayClient: 0,
    totalToTakeFromClient: 0,
    totalSettledAmount: 0,
    settledCount: 0,
  };
  const displaySettledTotal = payTakeTotals.totalSettledAmount ?? settledSummary.settledAmount ?? 0;
  const displaySettledCount = payTakeTotals.settledCount ?? settledSummary.count ?? 0;
  const paymentMethodBreakdown = overview?.paymentMethodBreakdown || [];

  return (
    <div className="space-y-5">
      {/* 3 Focused Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
          <span className="text-xs font-medium text-slate-500">Clients Dena</span>
          <div className="text-2xl font-bold text-amber-600 mt-1.5 tabular-nums">
            {formatCurrency(payTakeTotals.totalToPayClient, settings)}
          </div>
        </div>
        <div className="bg-[#2E8B57] text-white rounded-2xl p-5 shadow-sm">
          <span className="text-xs font-medium text-[#F0FFF0]/85">Clients Lena</span>
          <div className="text-2xl font-bold mt-1.5 tabular-nums">
            {formatCurrency(payTakeTotals.totalToTakeFromClient, settings)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
          <span className="text-xs font-medium text-slate-500">Total Settled ({displaySettledCount} full)</span>
          <div className="text-2xl font-bold text-[#3CB371] mt-1.5 tabular-nums">
            {formatCurrency(displaySettledTotal, settings)}
          </div>
        </div>
      </div>

      {/* Method Breakdown Pills (only shown when settled methods exist) */}
      {paymentMethodBreakdown.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {paymentMethodBreakdown.map((pm, i) => (
            <div
              key={`${pm.paymentFormat}-${pm.paymentMethod}-${i}`}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40 text-xs flex items-center gap-2"
            >
              <span className="font-semibold text-[#2E8B57] dark:text-[#8FBC8F]">{pm.paymentMethod}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F0FFF0] dark:bg-[#173526] text-[#2E8B57] uppercase">
                {pm.paymentFormat}
              </span>
              <span className="font-bold tabular-nums">{formatCurrency(pm.totalAmount, settings)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Clean Tabs + Date Filter + New Settlement */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'pending', label: `Pending (${pendingRecords.length})`, icon: Clock },
            { id: 'all', label: `All Records (${allRecords.length})`, icon: Table2 },
            { id: 'client', label: 'Client Balances', icon: Users },
            { id: 'history', label: 'History', icon: History },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#3CB371] text-white'
                    : 'bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] hover:bg-[#E4F7E4]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <button
            type="button"
            onClick={() => {
              setQuickClient(null);
              setQuickModalOpen(true);
            }}
            className="px-4 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            New Settlement
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading settlements..." />
        ) : tab === 'pending' ? (
          pendingRecords.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="All settled!" description="No pending settlements." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                  <tr>
                    <th className="px-4 py-3 text-left">Date</th>
                    <th className="px-4 py-3 text-left">Username</th>
                    <th className="px-4 py-3 text-left">Site</th>
                    <th className="px-4 py-3 text-right">Credit Left</th>
                    <th className="px-4 py-3 text-right">Our Share</th>
                    <th className="px-4 py-3 text-right">Settled</th>
                    <th className="px-4 py-3 text-center">Remaining Lena / Dena</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                  {pendingRecords.map((r) => (
                    <tr key={r._id} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                      <td className="px-4 py-3 text-slate-500">
                        <div>{formatDate(r.startDate, settings?.dateFormat)}</div>
                        {r.settledAt && areDifferentDates(r.settledAt, r.startDate) && (
                          <div className="text-[10px] text-[#2E8B57] font-medium">
                            Settled: {formatDate(r.settledAt, settings?.dateFormat)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        <div className="flex items-center gap-1.5">
                          <span>{r.username}</span>
                          {r.client?.status === 'inactive' && (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                              Inactive
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">{r.site}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {formatNumber(r.totalCredit, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">
                        {formatCurrency(r.ourShareAmount, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#3CB371]">
                        {formatCurrency(r.settledAmount || 0, settings)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex flex-col items-center gap-1">
                          {r.payTake?.direction === 'PAY_TO_CLIENT' ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                              Dena {formatCurrency(r.payTake.amount, settings)}
                            </span>
                          ) : r.payTake?.direction === 'TAKE_FROM_CLIENT' ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                              Lena {formatCurrency(r.payTake.amount, settings)}
                            </span>
                          ) : (
                            'Settled'
                          )}
                          {r.payoutSummary?.direction && (
                            <PayoutSummaryDisplay payoutSummary={r.payoutSummary} settings={settings} />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <StatusBadge value={r.settlementStatus} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(r)}
                          className="px-3 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold"
                        >
                          Settle
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'all' ? (
          allRecords.length === 0 ? (
            <EmptyState
              title="No records found"
              description="Use New Settlement above to record a direct settlement anytime."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                  <tr>
                    <th className="px-4 py-3 text-left">Date</th>
                    <th className="px-4 py-3 text-left">Username</th>
                    <th className="px-4 py-3 text-left">Site</th>
                    <th className="px-4 py-3 text-right">Credit Left</th>
                    <th className="px-4 py-3 text-right">Our Share</th>
                    <th className="px-4 py-3 text-right">Settled</th>
                    <th className="px-4 py-3 text-center">Remaining Lena / Dena</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                  {allRecords.map((r) => (
                    <tr key={r._id} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                      <td className="px-4 py-3 text-slate-500">
                        <div>{formatDate(r.startDate, settings?.dateFormat)}</div>
                        {r.settledAt && areDifferentDates(r.settledAt, r.startDate) && (
                          <div className="text-[10px] text-[#2E8B57] font-medium">
                            Settled: {formatDate(r.settledAt, settings?.dateFormat)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        <div className="flex items-center gap-1.5">
                          <span>{r.username}</span>
                          {r.client?.status === 'inactive' && (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                              Inactive
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">{r.site}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {formatNumber(r.totalCredit, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">
                        {formatCurrency(r.ourShareAmount, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#3CB371]">
                        {formatCurrency(r.settledAmount || 0, settings)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex flex-col items-center gap-1">
                          {r.payTake?.direction === 'PAY_TO_CLIENT' ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                              Dena {formatCurrency(r.payTake.amount, settings)}
                            </span>
                          ) : r.payTake?.direction === 'TAKE_FROM_CLIENT' ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                              Lena {formatCurrency(r.payTake.amount, settings)}
                            </span>
                          ) : (
                            <span className="text-slate-400">Settled</span>
                          )}
                          {r.payoutSummary?.direction && (
                            <PayoutSummaryDisplay payoutSummary={r.payoutSummary} settings={settings} />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <StatusBadge value={r.settlementStatus} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(r)}
                          className="px-3 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold"
                        >
                          Settle / Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'client' ? (
          clientWise.length === 0 ? (
            <EmptyState title="No client settlement data" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                  <tr>
                    <th className="px-4 py-3 text-left">Client</th>
                    <th className="px-4 py-3 text-right">Credit Left</th>
                    <th className="px-4 py-3 text-right">Settled</th>
                    <th className="px-4 py-3 text-right">Dena</th>
                    <th className="px-4 py-3 text-right">Lena</th>
                    <th className="px-4 py-3 text-center">Net Pending</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                  {clientWise.map((c, idx) => (
                    <tr key={`${c.username}-${idx}`}>
                      <td className="px-4 py-3 font-semibold">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>{c.clientName}</span>
                          <span className="font-mono text-slate-400">({c.username})</span>
                          {c.clientStatus === 'inactive' && (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                              Inactive
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {formatNumber(c.totalCredit || 0, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#3CB371]">
                        {formatCurrency(c.settledAmount, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-amber-600">
                        {formatCurrency(c.toPayClient || 0, settings)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#2E8B57]">
                        {formatCurrency(c.toTakeFromClient || 0, settings)}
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
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setQuickClient(c);
                            setQuickModalOpen(true);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold"
                        >
                          Settle
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : history.length === 0 ? (
          <EmptyState title="No settlement history yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                <tr>
                  <th className="px-4 py-3 text-left">Timestamp</th>
                  <th className="px-4 py-3 text-left">Username</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-left">User / Partner Lena</th>
                  <th className="px-4 py-3 text-left">Format / Method</th>
                  <th className="px-4 py-3 text-left">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                {history.map((h) => (
                  <tr key={h._id}>
                    <td className="px-4 py-3 text-slate-500">
                      <div>
                        {h.settlementDate
                          ? formatDate(h.settlementDate, settings?.dateFormat)
                          : formatDateTime(h.createdAt, settings?.dateFormat)}
                      </div>
                      {areDifferentDates(h.recordDate, h.settlementDate || h.createdAt) && (
                        <div className="text-[10px] text-slate-400">
                          Record: {formatDate(h.recordDate, settings?.dateFormat)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      <div className="flex items-center gap-1.5">
                        <span>{h.username}</span>
                        {h.client?.status === 'inactive' && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                            Inactive
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <StatusBadge value={h.newStatus} />
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#2E8B57]">
                      <div>{formatCurrency(h.transactionAmount ?? h.settledAmount, settings)}</div>
                      {Number(h.paymentAmount || 0) > 0 &&
                        Number(h.settledAmount || 0) > Number(h.paymentAmount || 0) && (
                          <div className="text-[10px] text-slate-400 font-normal">
                            Total: {formatCurrency(h.settledAmount, settings)}
                          </div>
                        )}
                    </td>
                    <td className="px-4 py-3">
                      {h.payoutSummary?.direction ? (
                        <PayoutSummaryDisplay payoutSummary={h.payoutSummary} settings={settings} />
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {h.paymentMethod || h.paymentFormat ? (
                        <span>
                          {h.paymentMethod || '—'}{' '}
                          {h.paymentFormat && (
                            <span className="text-[10px] uppercase text-slate-400">({h.paymentFormat})</span>
                          )}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{h.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <SettlementActionModal
        open={Boolean(selectedRecord)}
        onClose={() => setSelectedRecord(null)}
        record={selectedRecord}
        onUpdated={loadData}
      />

      <QuickSettlementModal
        open={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
        initialClient={quickClient}
        clientBalances={clientWise}
        onSaved={loadData}
      />
    </div>
  );
}

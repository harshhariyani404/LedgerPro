import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Download } from 'lucide-react';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../../services/api';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate, formatDateTime, formatNumber, areDifferentDates } from '../../utils/formatters';
import StatusBadge from '../common/StatusBadge';
import LoadingSpinner from '../common/LoadingSpinner';
import EmptyState from '../common/EmptyState';
import PayoutSummaryDisplay from '../settlements/PayoutSummaryDisplay';
import PeriodFilterBar from '../common/PeriodFilterBar';

export default function ClientDetailDrawer({ clientId, onClose }) {
  const { settings } = useSettings();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [periodFilter, setPeriodFilter] = useState({
    periodMode: 'all',
    startDate: '',
    endDate: '',
    site: '',
  });
  const backdropPressRef = useRef(false);

  useEffect(() => {
    if (!clientId) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [clientId, onClose]);

  useEffect(() => {
    if (!clientId) return;
    setLoading(true);
    api
      .get(`/clients/${clientId}`, {
        params: {
          ...(periodFilter.startDate ? { startDate: periodFilter.startDate } : {}),
          ...(periodFilter.endDate ? { endDate: periodFilter.endDate } : {}),
          ...(periodFilter.site ? { site: periodFilter.site } : {}),
        },
      })
      .then((res) => setData(res.data?.data || null))
      .catch((err) => toast.error(getApiErrorMessage(err, 'Failed to load client details.')))
      .finally(() => setLoading(false));
  }, [clientId, periodFilter, toast]);

  if (!clientId) return null;

  const client = data?.client;
  const totals = data?.totals || {};
  const partnerBreakdown = data?.partnerBreakdown || [];
  const records = data?.records || [];
  const settlementHistory = data?.settlementHistory || [];
  const clientHistory = data?.clientHistory || [];
  const bonuses = data?.bonuses || [];

  const handleExportClientRecords = async () => {
    try {
      await downloadAuthenticatedFile(
        `/clients/${clientId}/export`,
        {
          ...(periodFilter.startDate ? { startDate: periodFilter.startDate } : {}),
          ...(periodFilter.endDate ? { endDate: periodFilter.endDate } : {}),
          ...(periodFilter.site ? { site: periodFilter.site } : {}),
        },
        `${client?.username || 'client'}-ledger.xlsx`
      );
      toast.success('Client ledger Excel exported.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return createPortal(
    <div
      onMouseDown={(e) => {
        backdropPressRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropPressRef.current && e.target === e.currentTarget) {
          onClose?.();
        }
        backdropPressRef.current = false;
      }}
      className="fixed inset-0 !mt-0 z-50 flex justify-end bg-[#091510]/55 backdrop-blur-sm"
    >
      <div className="w-full max-w-3xl bg-white dark:bg-[#0F2419] h-full shadow-2xl border-l border-[#8FBC8F]/40 flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
              <span>{client?.clientName || 'Client Ledger'}</span>
              {client?.status && client.status !== 'active' && <StatusBadge value={client.status} />}
              {!loading && totals.overallStatus === 'PLUS' && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                  Plus +{formatCurrency(totals.overallAbsAmount || 0, settings)}
                </span>
              )}
              {!loading && totals.overallStatus === 'MINUS' && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                  Minus -{formatCurrency(totals.overallAbsAmount || 0, settings)}
                </span>
              )}
              {!loading && totals.overallStatus === 'EVEN' && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                  Even ({formatCurrency(0, settings)})
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Username: <span className="font-mono">{client?.username}</span> • Default Share:{' '}
              {client?.defaultSharePercentage ?? 100}%
              {Array.isArray(client?.attachedPartners) && client.attachedPartners.length > 0
                ? ` • Partners: ${client.attachedPartners
                    .map((p) => `${p.partnerName} (${p.sharePercentage}%)`)
                    .join(', ')}`
                : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {client && (
              <button
                type="button"
                onClick={handleExportClientRecords}
                className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-6 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
          <PeriodFilterBar
            compact
            periodMode={periodFilter.periodMode}
            startDate={periodFilter.startDate}
            endDate={periodFilter.endDate}
            site={periodFilter.site}
            showSite
            onChange={(next) => setPeriodFilter(next)}
          />
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <LoadingSpinner label="Loading client records & totals..." />
          ) : (
            <>
              <div
                className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                  totals.overallStatus === 'PLUS'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                    : totals.overallStatus === 'MINUS'
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                }`}
              >
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Overall Client Status (Plus / Minus)
                  </div>
                  <div
                    className={`text-lg font-bold mt-0.5 tabular-nums ${
                      totals.overallStatus === 'PLUS'
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : totals.overallStatus === 'MINUS'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {totals.overallStatus === 'PLUS'
                      ? `In Plus (+${formatCurrency(totals.overallAbsAmount || 0, settings)})`
                      : totals.overallStatus === 'MINUS'
                      ? `In Minus (-${formatCurrency(totals.overallAbsAmount || 0, settings)})`
                      : `Even (${formatCurrency(0, settings)})`}
                  </div>
                </div>
                <div className="text-right text-[11px] space-y-0.5 tabular-nums">
                  <div className="text-emerald-700 dark:text-emerald-300">
                    Total Plus (Settled + Pending): +{formatCurrency(totals.totalPlusAmount || 0, settings)}
                  </div>
                  <div className="text-rose-600 dark:text-rose-400">
                    Total Minus (Settled + Pending): -{formatCurrency(totals.totalMinusAmount || 0, settings)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500">Total Credit Left</div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums">
                    {formatNumber(totals.totalCredit, settings)}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                    +{formatNumber(totals.totalDeposit || 0, settings)} Dep / -{formatNumber(totals.totalWithdraw || 0, settings)} Wd
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">Settled Amount</div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums text-emerald-700 dark:text-emerald-300">
                    {formatCurrency(totals.totalSettledAmount, settings)}
                  </div>
                  <div className="text-[10px] text-emerald-700/85 dark:text-emerald-300/85 mt-0.5 space-y-0.5">
                    {totals.settledToUser > 0 && (
                      <div>User Lena {formatCurrency(totals.settledToUser, settings)}</div>
                    )}
                    {totals.settledFromUser > 0 && (
                      <div>Partners / Co. Lena {formatCurrency(totals.settledFromUser, settings)}</div>
                    )}
                    {!(totals.settledToUser > 0) && !(totals.settledFromUser > 0) && (
                      <div>{formatNumber(totals.totalRecords, settings)} record(s)</div>
                    )}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500">Pending Final / Share</div>
                  <div
                    className={`text-lg font-bold mt-0.5 tabular-nums ${
                      (totals.remainingShareAmount ?? totals.totalOurShareAmount) < 0
                        ? 'text-rose-600'
                        : 'text-emerald-600'
                    }`}
                  >
                    {formatCurrency(totals.remainingShareAmount ?? totals.totalOurShareAmount, settings)}
                  </div>
                  {totals.totalSettledAmount > 0 && (
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      After {formatCurrency(totals.totalSettledAmount, settings)} settled
                    </div>
                  )}
                </div>
                <div
                  className={`p-3.5 rounded-xl border ${
                    totals.netDirection === 'PAY_TO_CLIENT'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                      : totals.netDirection === 'TAKE_FROM_CLIENT'
                      ? 'bg-[#2E8B57] text-white border-[#2E8B57]'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div
                    className={`text-[11px] ${
                      totals.netDirection === 'TAKE_FROM_CLIENT'
                        ? 'text-[#F0FFF0]/85'
                        : totals.netDirection === 'PAY_TO_CLIENT'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-slate-500'
                    }`}
                  >
                    {totals.netDirection === 'PAY_TO_CLIENT'
                      ? 'Client Dena'
                      : totals.netDirection === 'TAKE_FROM_CLIENT'
                      ? 'Client Lena'
                      : 'Balance Status'}
                  </div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums">
                    {totals.netDirection === 'SETTLED'
                      ? 'Settled'
                      : formatCurrency(totals.netAmount || 0, settings)}
                  </div>
                </div>
              </div>

              {partnerBreakdown.length > 0 && (
                <div>
                  <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F] mb-2.5">
                    Individual Partner Lena / Dena Breakdown
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {partnerBreakdown.map((pb) => (
                      <div
                        key={pb.partnerId}
                        className="p-3.5 rounded-xl bg-[#F0FFF0]/70 dark:bg-[#142D20] border border-[#8FBC8F]/40 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            {pb.partnerName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {pb.recordCount} record(s) • Share Left:{' '}
                            {formatCurrency(pb.remainingShareAmount ?? pb.totalShareAmount, settings)}
                          </div>
                        </div>
                        <div className="text-right space-y-1">
                          {pb.gotAmount > 0 && (
                            <div>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Lena {formatCurrency(pb.gotAmount, settings)}
                              </span>
                            </div>
                          )}
                          {pb.paidAmount > 0 && (
                            <div>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                                Dena User {formatCurrency(pb.paidAmount, settings)}
                              </span>
                            </div>
                          )}
                          <div>
                            {pb.netDirection === 'PAY_TO_CLIENT' ? (
                              <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                Partner Dena {formatCurrency(pb.netAmount, settings)}
                              </span>
                            ) : pb.netDirection === 'TAKE_FROM_CLIENT' ? (
                              <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white text-[#2E8B57] border border-[#8FBC8F]">
                                Partner Lena {formatCurrency(pb.netAmount, settings)}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-500 font-medium">All Settled</span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                  Client Records ({records.length})
                </h4>
                {records.length === 0 ? (
                  <EmptyState title="No records for this client" description="Records linked to this client will appear here." />
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase">
                        <tr>
                          <th className="px-3 py-2.5 text-left">Date</th>
                          <th className="px-3 py-2.5 text-left">Site</th>
                          <th className="px-3 py-2.5 text-right">Credit</th>
                          <th className="px-3 py-2.5 text-right">Avail</th>
                          <th className="px-3 py-2.5 text-right">Final</th>
                          <th className="px-3 py-2.5 text-right">Share</th>
                          <th className="px-3 py-2.5 text-center">Remark</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {records.map((r) => (
                          <tr key={r._id}>
                            <td className="px-3 py-2.5">{formatDate(r.startDate, settings?.dateFormat)}</td>
                            <td className="px-3 py-2.5">{r.site}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {formatNumber(r.totalCredit, settings)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {formatNumber(r.availablePoints, settings)}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-semibold tabular-nums ${
                                (r.remainingFinalPoints ?? r.finalPoints) < 0 ? 'text-rose-600' : 'text-emerald-600'
                              }`}
                            >
                              {formatNumber(r.remainingFinalPoints ?? r.finalPoints, settings)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                              <div>{formatCurrency(r.remainingShareAmount ?? r.ourShareAmount, settings)}</div>
                              {r.settledAmount > 0 && (
                                <div className="text-[10px] text-[#3CB371]">
                                  Settled {formatCurrency(r.settledAmount, settings)}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <StatusBadge value={r.remark} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {settlementHistory.length > 0 && (
                <div>
                  <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F] mb-3">
                    Settlement Record ({settlementHistory.length})
                  </h4>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase">
                        <tr>
                          <th className="px-3 py-2.5 text-left">Date</th>
                          <th className="px-3 py-2.5 text-right">Amount</th>
                          <th className="px-3 py-2.5 text-left">User / Partner Lena</th>
                          <th className="px-3 py-2.5 text-left">Method</th>
                          <th className="px-3 py-2.5 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {settlementHistory.map((h) => (
                          <tr key={h._id}>
                            <td className="px-3 py-2.5 text-slate-500">
                              <div>{formatDate(h.settlementDate || h.createdAt, settings?.dateFormat)}</div>
                              {areDifferentDates(h.recordDate, h.settlementDate || h.createdAt) && (
                                <div className="text-[10px] text-slate-400">
                                  Record: {formatDate(h.recordDate, settings?.dateFormat)}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#2E8B57]">
                              {formatCurrency(h.transactionAmount ?? h.settledAmount, settings)}
                            </td>
                            <td className="px-3 py-2.5">
                              {h.payoutSummary?.direction ? (
                                <PayoutSummaryDisplay payoutSummary={h.payoutSummary} settings={settings} />
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                              {h.paymentMethod || h.paymentFormat || '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <StatusBadge value={h.newStatus} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {bonuses.length > 0 && (
                <div>
                  <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F] mb-3">
                    Partner Bonus Given ({bonuses.length}) <span className="text-[11px] font-normal text-slate-400">• Info Only</span>
                  </h4>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase">
                        <tr>
                          <th className="px-3 py-2.5 text-left">Date</th>
                          <th className="px-3 py-2.5 text-left">Partner</th>
                          <th className="px-3 py-2.5 text-left">Bonus Label</th>
                          <th className="px-3 py-2.5 text-right">Amount</th>
                          <th className="px-3 py-2.5 text-left">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {bonuses.map((b) => (
                          <tr key={b._id}>
                            <td className="px-3 py-2.5 text-slate-500">{formatDate(b.bonusDate, settings?.dateFormat)}</td>
                            <td className="px-3 py-2.5 font-semibold">{b.partnerNameSnapshot || 'Partner'}</td>
                            <td className="px-3 py-2.5">{b.bonusType || 'Bonus'}</td>
                            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[#2E8B57]">
                              {formatCurrency(b.amount, settings)}
                            </td>
                            <td className="px-3 py-2.5 text-slate-500">{b.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {(() => {
                const partnerUpdates = clientHistory.filter(
                  (ch) =>
                    ch.action === 'PARTNERS_UPDATED' ||
                    (ch.action === 'CREATED' && Array.isArray(ch.newPartners) && ch.newPartners.length > 0)
                );
                return (
                  <div>
                    <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F] mb-3">
                      Partner Update History ({partnerUpdates.length})
                    </h4>
                    {partnerUpdates.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        No partner changes recorded yet. Updates to partners will appear here with date &amp; time.
                      </p>
                    ) : (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase">
                            <tr>
                              <th className="px-3 py-2.5 text-left">Date &amp; Time</th>
                              <th className="px-3 py-2.5 text-left">Change</th>
                              <th className="px-3 py-2.5 text-left">Previous Partners</th>
                              <th className="px-3 py-2.5 text-left">Updated Partners</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {partnerUpdates.map((ch, idx) => (
                              <tr key={ch._id || idx}>
                                <td className="px-3 py-2.5 whitespace-nowrap text-slate-500 align-top">
                                  {formatDateTime(ch.changedAt, settings?.dateFormat)}
                                </td>
                                <td className="px-3 py-2.5 align-top">
                                  <span
                                    className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                      ch.action === 'CREATED'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                        : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                    }`}
                                  >
                                    {ch.action === 'CREATED' ? 'Initial Partners' : 'Partners Updated'}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 align-top">
                                  {Array.isArray(ch.previousPartners) && ch.previousPartners.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {ch.previousPartners.map((p, i) => (
                                        <span
                                          key={`${p.partnerId || p.partnerName}-${i}`}
                                          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-600 dark:text-slate-300"
                                        >
                                          {p.partnerName} ({p.sharePercentage}%)
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 align-top">
                                  {Array.isArray(ch.newPartners) && ch.newPartners.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {ch.newPartners.map((p, i) => (
                                        <span
                                          key={`${p.partnerId || p.partnerName}-${i}`}
                                          className="px-1.5 py-0.5 rounded bg-[#F0FFF0] dark:bg-[#173526] border border-[#8FBC8F]/40 text-[10px] font-semibold text-[#2E8B57] dark:text-[#8FBC8F]"
                                        >
                                          {p.partnerName} ({p.sharePercentage}%)
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">None</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

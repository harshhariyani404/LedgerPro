import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, ArrowLeftRight, Trash2, Download } from 'lucide-react';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../../services/api';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatDate,
  formatPaymentMethod,
  toInputDateValue,
  sanitizeNumberInput,
} from '../../utils/formatters';
import StatusBadge from '../common/StatusBadge';
import LoadingSpinner from '../common/LoadingSpinner';
import EmptyState from '../common/EmptyState';
import PaymentMethodSelector from '../common/PaymentMethodSelector';
import PeriodFilterBar from '../common/PeriodFilterBar';

export default function PartnerDetailDrawer({ partnerId, onClose, onSettled }) {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();
  const paymentMethodOptions = getMasterOptions('PAYMENT_METHOD');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [periodFilter, setPeriodFilter] = useState({
    periodMode: 'all',
    startDate: '',
    endDate: '',
    site: '',
  });
  const [transferForm, setTransferForm] = useState(null);
  const [savingTransfer, setSavingTransfer] = useState(false);
  const backdropPressRef = useRef(false);

  useEffect(() => {
    if (!partnerId) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [partnerId, onClose]);

  const loadPartner = useCallback(() => {
    if (!partnerId) return;
    setLoading(true);
    api
      .get(`/partners/${partnerId}`, {
        params: {
          ...(periodFilter.startDate ? { startDate: periodFilter.startDate } : {}),
          ...(periodFilter.endDate ? { endDate: periodFilter.endDate } : {}),
          ...(periodFilter.site ? { site: periodFilter.site } : {}),
        },
      })
      .then((res) => setData(res.data?.data || null))
      .catch((err) => toast.error(getApiErrorMessage(err, 'Failed to load partner breakdown.')))
      .finally(() => setLoading(false));
  }, [partnerId, periodFilter, toast]);

  useEffect(() => {
    setTransferForm(null);
    loadPartner();
  }, [loadPartner]);

  if (!partnerId) return null;

  const partner = data?.partner;
  const clientBreakdown = data?.clientBreakdown || [];
  const interPartnerBalances = data?.interPartnerBalances || [];
  const transfers = data?.transfers || [];
  const records = data?.records || [];
  const bonuses = data?.bonuses || [];
  const totals = data?.totals || {};

  const openTransferForm = (coPartner) => {
    const isPay = coPartner.netDirection === 'PAY_TO_PARTNER';
    const defaultOpt = paymentMethodOptions[0];
    const defaultMethod = defaultOpt
      ? formatPaymentMethod(defaultOpt.label, defaultOpt.subOptions?.[0] || '')
      : '';
    setTransferForm({
      fromPartnerId: isPay ? partnerId : coPartner.partnerId,
      toPartnerId: isPay ? coPartner.partnerId : partnerId,
      counterpartName: coPartner.partnerName,
      directionLabel: isPay
        ? `${partner?.partnerName} Dena to ${coPartner.partnerName}`
        : `${coPartner.partnerName} Dena to ${partner?.partnerName}`,
      amount: coPartner.netAmount || '',
      transferDate: toInputDateValue(new Date()),
      paymentFormat: 'MONEY',
      paymentMethod: defaultMethod,
      notes: '',
    });
  };

  const handleSaveTransfer = async (e) => {
    e.preventDefault();
    if (!transferForm) return;
    setSavingTransfer(true);
    try {
      await api.post('/partners/transfers', {
        fromPartnerId: transferForm.fromPartnerId,
        toPartnerId: transferForm.toPartnerId,
        amount: Number(transferForm.amount),
        transferDate: transferForm.transferDate,
        paymentFormat: transferForm.paymentFormat || 'MONEY',
        paymentMethod: transferForm.paymentMethod || '',
        notes: transferForm.notes.trim(),
      });
      toast.success('Partner settlement recorded.');
      setTransferForm(null);
      loadPartner();
      onSettled?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save partner settlement.'));
    } finally {
      setSavingTransfer(false);
    }
  };

  const handleDeleteTransfer = async (transferId) => {
    try {
      await api.delete(`/partners/transfers/${transferId}`);
      toast.success('Partner settlement entry removed.');
      loadPartner();
      onSettled?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to remove settlement entry.'));
    }
  };

  const handleExportPartnerLedger = async () => {
    try {
      await downloadAuthenticatedFile(
        `/partners/${partnerId}/export`,
        {
          ...(periodFilter.startDate ? { startDate: periodFilter.startDate } : {}),
          ...(periodFilter.endDate ? { endDate: periodFilter.endDate } : {}),
          ...(periodFilter.site ? { site: periodFilter.site } : {}),
        },
        `${partner?.partnerName || partner?.username || 'partner'}-ledger.xlsx`
      );
      toast.success('Partner ledger Excel exported.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export partner ledger.'));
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
        <div className="px-6 py-4 border-b border-[#8FBC8F]/35 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-[#2E8B57] dark:text-white">
              {partner?.partnerName || 'Partner Client Breakdown'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Code: <span className="font-mono">{partner?.username}</span>
              {partner?.phone ? ` • ${partner.phone}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {partner && (
              <button
                type="button"
                onClick={handleExportPartnerLedger}
                className="px-3 py-1.5 rounded-xl bg-[#F0FFF0] dark:bg-[#173526] hover:bg-[#E2F8E2] text-[#2E8B57] dark:text-[#8FBC8F] border border-[#8FBC8F]/50 text-xs font-semibold flex items-center gap-1.5"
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

        <div className="px-6 py-2.5 border-b border-[#8FBC8F]/25 bg-[#F0FFF0]/40 dark:bg-[#091510]">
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
            <LoadingSpinner label="Calculating client-by-client partner balances..." />
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-[#F0FFF0]/70 dark:bg-[#142D20] border border-[#8FBC8F]/40">
                  <div className="text-[11px] text-slate-500">Clients / Records</div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums">
                    {clientBreakdown.length} / {totals.totalRecords || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#2E8B57] text-white">
                  <div className="text-[11px] text-[#F0FFF0]/85">Lena From Clients</div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums">
                    {formatCurrency(totals.toTakeFromClient || 0, settings)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">Dena To Clients</div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums text-amber-700 dark:text-amber-300">
                    {formatCurrency(totals.toPayClient || 0, settings)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F0FFF0]/70 dark:bg-[#142D20] border border-[#8FBC8F]/40">
                  <div className="text-[11px] text-slate-500">Total Settled</div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums text-[#3CB371]">
                    {formatCurrency(totals.settledPartnerAmount || 0, settings)}
                  </div>
                  {(totals.gotFromClientsAmount > 0 || totals.paidToClientsAmount > 0) && (
                    <div className="text-[10px] text-slate-500 mt-0.5 space-y-0.5">
                      {totals.gotFromClientsAmount > 0 && (
                        <div>Lena {formatCurrency(totals.gotFromClientsAmount, settings)}</div>
                      )}
                      {totals.paidToClientsAmount > 0 && (
                        <div>Dena User {formatCurrency(totals.paidToClientsAmount, settings)}</div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Inter-Partner Lena / Dena */}
              <div>
                <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F] mb-2.5">
                  Lena / Dena With Other Partners ({interPartnerBalances.length})
                </h4>
                {interPartnerBalances.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No settled inter-partner lena/dena yet. They appear automatically after settling a multi-partner client record and selecting who handled the cash.
                  </p>
                ) : (
                  <div className="border border-[#8FBC8F]/35 rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                        <tr>
                          <th className="px-3 py-2.5 text-left">Co-Partner</th>
                          <th className="px-3 py-2.5 text-right">Shared</th>
                          <th className="px-3 py-2.5 text-right">Dena (To Them)</th>
                          <th className="px-3 py-2.5 text-right">Lena (From Them)</th>
                          <th className="px-3 py-2.5 text-center">Net Between Partners</th>
                          <th className="px-3 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                        {interPartnerBalances.map((ip) => (
                          <tr key={ip.partnerId}>
                            <td className="px-3 py-2.5 font-semibold">{ip.partnerName}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{ip.sharedRecords}</td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-amber-600">
                              {formatCurrency(ip.toPayPartner, settings)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#2E8B57]">
                              {formatCurrency(ip.toReceiveFromPartner, settings)}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {ip.netDirection === 'PAY_TO_PARTNER' ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                  Dena {ip.partnerName} {formatCurrency(ip.netAmount, settings)}
                                </span>
                              ) : ip.netDirection === 'RECEIVE_FROM_PARTNER' ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                                  Lena {formatCurrency(ip.netAmount, settings)}
                                </span>
                              ) : (
                                <span className="text-slate-400">Balanced</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {ip.netAmount > 0.0001 && (
                                <button
                                  type="button"
                                  onClick={() => openTransferForm(ip)}
                                  className="px-2.5 py-1 rounded-lg bg-[#3CB371] hover:bg-[#2E8B57] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                                >
                                  <ArrowLeftRight className="w-3 h-3" /> Settle
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {transferForm && (
                  <form
                    onSubmit={handleSaveTransfer}
                    className="mt-3 p-4 rounded-xl bg-[#F0FFF0]/75 dark:bg-[#142D20] border border-[#8FBC8F]/50 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
                        Record Settlement: {transferForm.directionLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTransferForm(null)}
                        className="text-xs text-slate-400 hover:text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">Amount *</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          value={transferForm.amount}
                          onChange={(e) =>
                            setTransferForm({
                              ...transferForm,
                              amount: sanitizeNumberInput(e.target.value, { allowNegative: false }),
                            })
                          }
                          className="w-full px-3 py-1.5 text-xs font-mono rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">Date</label>
                        <input
                          type="date"
                          required
                          value={transferForm.transferDate}
                          onChange={(e) => setTransferForm({ ...transferForm, transferDate: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">Payment Method</label>
                        <PaymentMethodSelector
                          value={transferForm.paymentMethod}
                          onChange={(val) => setTransferForm({ ...transferForm, paymentMethod: val })}
                          options={paymentMethodOptions}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={transferForm.notes}
                        onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
                        placeholder="Optional reference note (UPI / Cash / Havala)..."
                        className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800"
                      />
                      <button
                        type="submit"
                        disabled={savingTransfer}
                        className="px-4 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {savingTransfer ? 'Saving...' : 'Save Settlement'}
                      </button>
                    </div>
                  </form>
                )}

                {transfers.length > 0 && (
                  <div className="mt-3 border border-[#8FBC8F]/30 rounded-xl overflow-hidden">
                    <div className="px-3 py-2 bg-[#F0FFF0]/70 dark:bg-[#142D20] text-[11px] font-bold text-[#2E8B57] dark:text-[#8FBC8F] uppercase">
                      Partner-to-Partner Settlement History ({transfers.length})
                    </div>
                    <div className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                      {transfers.map((t) => (
                        <div key={t._id} className="px-3 py-2 flex items-center justify-between text-xs gap-2">
                          <div>
                            <span className="font-semibold">{t.fromPartnerName}</span>{' '}
                            <span className="text-slate-400">dena to</span>{' '}
                            <span className="font-semibold">{t.toPartnerName}</span>{' '}
                            <span className="font-bold text-[#2E8B57]">
                              {formatCurrency(t.amount, settings)}
                            </span>
                            {t.paymentMethod && (
                              <span className="text-[11px] text-slate-500"> • {t.paymentMethod}</span>
                            )}
                            {t.notes && <span className="text-[11px] text-slate-400"> ({t.notes})</span>}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] text-slate-400">
                              {formatDate(t.transferDate, settings?.dateFormat)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteTransfer(t._id)}
                              title="Remove transfer"
                              className="p-1 rounded text-slate-400 hover:text-rose-500"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Client-by-Client Breakdown */}
              <div>
                <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F] mb-2.5">
                  Client-by-Client Breakdown ({clientBreakdown.length})
                </h4>
                {clientBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500">No clients attached to this partner yet.</p>
                ) : (
                  <div className="border border-[#8FBC8F]/35 rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                        <tr>
                          <th className="px-3 py-2.5 text-left">Client</th>
                          <th className="px-3 py-2.5 text-right">Share %</th>
                          <th className="px-3 py-2.5 text-right">Settled Record</th>
                          <th className="px-3 py-2.5 text-right">Lena From Client</th>
                          <th className="px-3 py-2.5 text-right">Dena To Client</th>
                          <th className="px-3 py-2.5 text-center">Net Left</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                        {clientBreakdown.map((cb) => (
                          <tr key={cb.clientId || cb.username}>
                            <td className="px-3 py-2.5 font-semibold">
                              {cb.clientName}{' '}
                              <span className="font-mono text-slate-400">({cb.username})</span>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {cb.configuredSharePercentage}%
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-[11px]">
                              {cb.gotAmount > 0 && (
                                <div className="font-semibold text-[#2E8B57]">
                                  Lena {formatCurrency(cb.gotAmount, settings)}
                                </div>
                              )}
                              {cb.paidAmount > 0 && (
                                <div className="font-semibold text-amber-600">
                                  Dena {formatCurrency(cb.paidAmount, settings)}
                                </div>
                              )}
                              {!(cb.gotAmount > 0) && !(cb.paidAmount > 0) && (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#2E8B57]">
                              {formatCurrency(cb.toTakeFromClient, settings)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-amber-600">
                              {formatCurrency(cb.toPayClient, settings)}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {cb.netDirection === 'TAKE_FROM_CLIENT' ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                                  Lena {formatCurrency(cb.netAmount, settings)}
                                </span>
                              ) : cb.netDirection === 'PAY_TO_CLIENT' ? (
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                  Dena {formatCurrency(cb.netAmount, settings)}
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

              {/* Record-level details */}
              <div>
                <h4 className="text-sm font-bold mb-2.5">Individual Records ({records.length})</h4>
                {records.length === 0 ? (
                  <EmptyState title="No partner records yet" description="Records linked to this partner appear here." />
                ) : (
                  <div className="border border-[#8FBC8F]/35 rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                        <tr>
                          <th className="px-3 py-2.5 text-left">Date</th>
                          <th className="px-3 py-2.5 text-left">Client</th>
                          <th className="px-3 py-2.5 text-right">Share %</th>
                          <th className="px-3 py-2.5 text-center">Partner Lena / Dena</th>
                          <th className="px-3 py-2.5 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                        {records.map((r) => (
                          <tr key={r._id}>
                            <td className="px-3 py-2.5 text-slate-500">
                              {formatDate(r.startDate, settings?.dateFormat)}
                            </td>
                            <td className="px-3 py-2.5 font-semibold">{r.username}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              {r.thisPartnerSharePercentage}%
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <div className="flex flex-col items-center gap-0.5">
                                {r.thisPartnerPayTake?.direction === 'TAKE_FROM_CLIENT' ? (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                                    Lena {formatCurrency(r.thisPartnerPayTake.amount, settings)}
                                  </span>
                                ) : r.thisPartnerPayTake?.direction === 'PAY_TO_CLIENT' ? (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                    Dena {formatCurrency(r.thisPartnerPayTake.amount, settings)}
                                  </span>
                                ) : r.thisPartnerSettledAmount > 0 ? (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    {r.thisPartnerDirection === 'PAY_TO_CLIENT' ? 'Dena User' : 'Partner Lena'}{' '}
                                    {formatCurrency(r.thisPartnerSettledAmount, settings)}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">
                                    {formatCurrency(r.thisPartnerShareAmount, settings)}
                                  </span>
                                )}
                                {r.thisPartnerPayTake?.direction !== 'SETTLED' &&
                                  r.thisPartnerSettledAmount > 0 && (
                                    <span className="text-[10px] text-slate-500">
                                      {r.thisPartnerDirection === 'PAY_TO_CLIENT' ? 'Dena' : 'Lena'}{' '}
                                      {formatCurrency(r.thisPartnerSettledAmount, settings)}
                                    </span>
                                  )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <StatusBadge value={r.settlementStatus} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {bonuses.length > 0 && (
                <div>
                  <h4 className="text-sm font-bold text-[#2E8B57] dark:text-[#8FBC8F] mb-2.5">
                    Bonus Given To Clients ({bonuses.length}) <span className="text-[11px] font-normal text-slate-400">• Info Only</span>
                  </h4>
                  <div className="border border-[#8FBC8F]/35 rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                        <tr>
                          <th className="px-3 py-2.5 text-left">Date</th>
                          <th className="px-3 py-2.5 text-left">Client</th>
                          <th className="px-3 py-2.5 text-left">Bonus Label</th>
                          <th className="px-3 py-2.5 text-right">Amount</th>
                          <th className="px-3 py-2.5 text-left">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                        {bonuses.map((b) => (
                          <tr key={b._id}>
                            <td className="px-3 py-2.5 text-slate-500">{formatDate(b.bonusDate, settings?.dateFormat)}</td>
                            <td className="px-3 py-2.5 font-semibold">
                              {b.clientNameSnapshot || b.usernameSnapshot}{' '}
                              {b.usernameSnapshot && b.clientNameSnapshot !== b.usernameSnapshot && (
                                <span className="font-mono text-slate-400">({b.usernameSnapshot})</span>
                              )}
                            </td>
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
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

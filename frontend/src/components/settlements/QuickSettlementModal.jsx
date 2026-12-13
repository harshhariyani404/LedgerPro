import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import PaymentMethodSelector from '../common/PaymentMethodSelector';
import { api, getApiErrorMessage } from '../../services/api';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatNumber,
  formatPaymentMethod,
  toInputDateValue,
  sanitizeNumberInput,
} from '../../utils/formatters';

export default function QuickSettlementModal({
  open,
  onClose,
  initialClient = null,
  clientBalances = [],
  onSaved,
}) {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();
  const paymentMethodOptions = getMasterOptions('PAYMENT_METHOD');

  const [clients, setClients] = useState([]);
  const [partners, setPartners] = useState([]);
  const [form, setForm] = useState({
    clientId: '',
    username: '',
    direction: 'TAKE_FROM_CLIENT',
    amount: '',
    settlementDate: toInputDateValue(new Date()),
    recordCreatedDate: '',
    paymentFormat: 'MONEY',
    paymentMethod: '',
    handledByPartnerId: '',
    deductFromCredit: true,
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    Promise.all([
      api.get('/clients/options', { params: { includeInactive: 'true' } }),
      api.get('/partners/options'),
    ])
      .then(([cRes, pRes]) => {
        setClients(cRes.data?.data || []);
        setPartners(pRes.data?.data || []);
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const defaultOpt = paymentMethodOptions[0];
    const defaultPaymentMethod = defaultOpt
      ? formatPaymentMethod(defaultOpt.label, defaultOpt.subOptions?.[0] || '')
      : '';

    setForm({
      clientId: initialClient?.clientId || '',
      username: initialClient?.username || '',
      direction:
        initialClient?.netDirection === 'PAY_TO_CLIENT' ? 'PAY_TO_CLIENT' : 'TAKE_FROM_CLIENT',
      amount: initialClient?.netAmount > 0 ? String(initialClient.netAmount) : '',
      settlementDate: toInputDateValue(new Date()),
      recordCreatedDate: '',
      paymentFormat: 'MONEY',
      paymentMethod: defaultPaymentMethod,
      handledByPartnerId: '',
      deductFromCredit: true,
      notes: '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialClient]);

  const findClientBalance = (clientId, username = '') => {
    return (
      clientBalances.find(
        (cb) =>
          (clientId && String(cb.clientId || '') === String(clientId)) ||
          (username && cb.username?.toLowerCase() === username.trim().toLowerCase())
      ) || null
    );
  };

  const selectedBalance = findClientBalance(form.clientId, form.username);

  const handleClientSelect = (clientId) => {
    const found = clients.find((c) => c._id === clientId);
    const bal = findClientBalance(clientId, found?.username || '');
    setForm((prev) => ({
      ...prev,
      clientId,
      username: found ? found.username : '',
      direction:
        bal?.netDirection === 'PAY_TO_CLIENT'
          ? 'PAY_TO_CLIENT'
          : bal?.netDirection === 'TAKE_FROM_CLIENT'
          ? 'TAKE_FROM_CLIENT'
          : prev.direction,
      amount: bal?.netAmount > 0 ? String(bal.netAmount) : found ? '' : prev.amount,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.clientId && !form.username.trim()) {
      toast.error('Please select a client or enter a username.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/settlements/direct', {
        clientId: form.clientId || null,
        username: form.username.trim(),
        direction: form.direction,
        amount: Number(form.amount),
        settlementDate: form.settlementDate,
        recordCreatedDate: form.recordCreatedDate || null,
        paymentFormat: form.paymentFormat || 'MONEY',
        paymentMethod: form.paymentMethod || '',
        handledByPartnerId: form.handledByPartnerId || null,
        deductFromCredit: form.deductFromCredit,
        notes: form.notes.trim(),
      });
      toast.success(`Settlement recorded for "${form.username || 'client'}"`);
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save settlement.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New Direct Settlement"
      subtitle="Settle pending balances or record an anytime Lena / Dena settlement for any client."
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className={`grid grid-cols-1 ${form.clientId ? '' : 'sm:grid-cols-2'} gap-3`}>
          <div>
            <label className="block text-xs font-semibold mb-1">Client</label>
            <select
              value={form.clientId}
              onChange={(e) => handleClientSelect(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">-- Custom / By Username --</option>
              {clients.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.clientName} ({c.username}){c.status === 'inactive' ? ' — Inactive' : ''}
                </option>
              ))}
            </select>
          </div>
          {!form.clientId && (
            <div>
              <label className="block text-xs font-semibold mb-1">Username *</label>
              <input
                type="text"
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="Client / account username"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          )}
        </div>

        {selectedBalance && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#F0FFF0]/75 dark:bg-[#142D20] border border-[#8FBC8F]/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 dark:text-slate-300">
              CR (Credit): <strong className="tabular-nums">{formatNumber(selectedBalance.totalCredit || 0, settings)}</strong>
            </span>
            <span>
              {selectedBalance.netDirection === 'PAY_TO_CLIENT' ? (
                <span className="font-bold text-amber-600">
                  Pending: Dena {formatCurrency(selectedBalance.netAmount, settings)}
                </span>
              ) : selectedBalance.netDirection === 'TAKE_FROM_CLIENT' ? (
                <span className="font-bold text-[#2E8B57]">
                  Pending: Lena {formatCurrency(selectedBalance.netAmount, settings)}
                </span>
              ) : (
                <span className="text-slate-400">All pending settled</span>
              )}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Type *</label>
            <select
              value={form.direction}
              onChange={(e) => setForm({ ...form, direction: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="TAKE_FROM_CLIENT">Lena From Client</option>
              <option value="PAY_TO_CLIENT">Dena To Client</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Amount *</label>
            <input
              type="text"
              inputMode="decimal"
              required
              value={form.amount}
              onChange={(e) =>
                setForm({
                  ...form,
                  amount: sanitizeNumberInput(e.target.value, { allowNegative: false }),
                })
              }
              placeholder="e.g., 100000"
              className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Settled Date *</label>
            <input
              type="date"
              required
              value={form.settlementDate}
              onChange={(e) => setForm({ ...form, settlementDate: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">
              Record Date <span className="text-[10px] font-normal text-slate-400">(Optional)</span>
            </label>
            <input
              type="date"
              value={form.recordCreatedDate}
              onChange={(e) => setForm({ ...form, recordCreatedDate: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Format (Money / Token)</label>
            <select
              value={form.paymentFormat}
              onChange={(e) => setForm({ ...form, paymentFormat: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="MONEY">Money</option>
              <option value="TOKEN">Token</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Payment Method</label>
            <PaymentMethodSelector
              value={form.paymentMethod}
              onChange={(val) => setForm({ ...form, paymentMethod: val })}
              options={paymentMethodOptions}
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Cash / Settlement Handled By Partner (Optional)</label>
          <select
            value={form.handledByPartnerId}
            onChange={(e) => setForm({ ...form, handledByPartnerId: e.target.value })}
            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="">Company / Admin (Direct)</option>
            {partners.map((p) => (
              <option key={p._id} value={p._id}>
                {p.partnerName} ({p.username})
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={form.deductFromCredit}
            onChange={(e) => setForm({ ...form, deductFromCredit: e.target.checked })}
            className="rounded border-slate-300 text-[#3CB371]"
          />
          Apply to open pending records first &amp; revive/adjust Current Pts (CR stays unchanged)
        </label>

        <div>
          <label className="block text-xs font-semibold mb-1">Notes</label>
          <input
            type="text"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Cash / Havala / UPI / IMPS reference..."
            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-xs font-semibold rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Settlement'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

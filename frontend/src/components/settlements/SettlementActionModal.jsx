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

export default function SettlementActionModal({ open, onClose, record, onUpdated }) {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();
  const paymentMethodOptions = getMasterOptions('PAYMENT_METHOD');

  const [form, setForm] = useState({
    status: 'SETTLED',
    settlementDate: toInputDateValue(new Date()),
    paymentAmount: 0,
    deductFromCredit: true,
    paymentFormat: 'MONEY',
    paymentMethod: '',
    handledByPartnerId: '',
    notes: '',
    updateRecordRemark: true,
  });
  const [saving, setSaving] = useState(false);

  const expectedAbs = Math.abs(Number(record?.ourShareAmount || 0));
  const alreadySettled = Math.abs(Number(record?.settledAmount || 0));
  const remainingPending = Math.max(0, Number((expectedAbs - alreadySettled).toFixed(2)));

  useEffect(() => {
    if (!open || !record) return;
    const defaultOpt = paymentMethodOptions[0];
    const defaultPaymentMethod = defaultOpt
      ? formatPaymentMethod(defaultOpt.label, defaultOpt.subOptions?.[0] || '')
      : '';
    const rem = Math.max(
      0,
      Number((Math.abs(record.ourShareAmount || 0) - Math.abs(record.settledAmount || 0)).toFixed(2))
    );
    setForm({
      status: record.settlementStatus === 'SETTLED' ? 'PENDING' : 'SETTLED',
      settlementDate: toInputDateValue(new Date()),
      paymentAmount: record.settlementStatus === 'SETTLED' ? 0 : rem,
      deductFromCredit: true,
      paymentFormat: record.paymentFormat || 'MONEY',
      paymentMethod: record.paymentMethod || defaultPaymentMethod,
      handledByPartnerId: record.handledByPartner?._id || record.handledByPartner || '',
      notes: record.settlementNotes || '',
      updateRecordRemark: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, record]);

  if (!record) return null;

  const isPaying = form.status === 'SETTLED' || (form.status === 'PENDING' && Number(form.paymentAmount || 0) > 0);
  const enteredPayment = Math.abs(Number(form.paymentAmount || 0));
  const projectedRemaining = Math.max(0, Number((remainingPending - enteredPayment).toFixed(2)));
  const projectedCredit =
    isPaying && form.deductFromCredit
      ? Number((Number(record.totalCredit || 0) - enteredPayment).toFixed(2))
      : Number(record.totalCredit || 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        status: form.status,
        settlementDate: form.settlementDate,
        deductFromCredit: form.deductFromCredit,
        paymentFormat: form.paymentFormat || '',
        paymentMethod: form.paymentMethod || '',
        handledByPartnerId: form.handledByPartnerId || null,
        notes: form.notes.trim(),
        updateRecordRemark: form.updateRecordRemark,
      };
      if (form.status === 'CANCELLED' || (form.status === 'PENDING' && enteredPayment === 0)) {
        payload.settledAmount = 0;
      } else {
        payload.paymentAmount = enteredPayment;
      }

      const res = await api.post(`/settlements/record/${record._id}`, payload);
      const updatedStatus =
        res.data?.data?.record?.settlementStatus || res.data?.data?.settlementStatus || form.status;
      toast.success(`Settlement saved (${updatedStatus}) for "${record.username}"`);
      onUpdated?.();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update settlement status.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Update Settlement & Payment Method"
      subtitle={`Record for "${record.username}" (${record.site}) — Share: ${formatCurrency(
        record.ourShareAmount,
        settings
      )}`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Live Balance Breakdown */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-2xl bg-[#F0FFF0]/70 dark:bg-[#142D20] border border-[#8FBC8F]/40 text-xs">
          <div>
            <span className="text-[11px] text-slate-500 block">Total Credit</span>
            <span className="font-bold tabular-nums">{formatNumber(record.totalCredit || 0, settings)}</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Expected Share</span>
            <span className="font-bold tabular-nums">{formatCurrency(expectedAbs, settings)}</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Already Settled</span>
            <span className="font-bold tabular-nums text-[#3CB371]">{formatCurrency(alreadySettled, settings)}</span>
          </div>
          <div>
            <span className="text-[11px] text-slate-500 block">Pending Left</span>
            <span className="font-bold tabular-nums text-amber-600">{formatCurrency(remainingPending, settings)}</span>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Settlement Status
          </label>
          <select
            value={form.status}
            onChange={(e) => {
              const nextStatus = e.target.value;
              setForm((prev) => ({
                ...prev,
                status: nextStatus,
                paymentAmount:
                  nextStatus === 'CANCELLED'
                    ? 0
                    : nextStatus === 'SETTLED' && Number(prev.paymentAmount || 0) === 0
                    ? remainingPending
                    : prev.paymentAmount,
              }));
            }}
            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
          >
            <option value="SETTLED">Pay / Receive Settlement (Full or Partial)</option>
            <option value="PENDING">Keep PENDING (Partial Pay or Reset to 0)</option>
            <option value="HOLD">HOLD</option>
            <option value="CANCELLED">CANCELLED</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Format (Money / Token)
            </label>
            <select
              value={form.paymentFormat}
              onChange={(e) => setForm({ ...form, paymentFormat: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="MONEY">Money</option>
              <option value="TOKEN">Token</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Payment Method
            </label>
            <PaymentMethodSelector
              value={form.paymentMethod}
              onChange={(val) => setForm({ ...form, paymentMethod: val })}
              options={paymentMethodOptions}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Settlement Date
            </label>
            <input
              type="date"
              required
              value={form.settlementDate}
              onChange={(e) => setForm({ ...form, settlementDate: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {form.paymentFormat === 'TOKEN' ? 'Pay / Receive Tokens Now' : 'Pay / Receive Amount Now'}
            </label>
            <input
              type="text"
              inputMode="decimal"
              disabled={form.status === 'CANCELLED'}
              value={form.status === 'CANCELLED' ? 0 : form.paymentAmount}
              onChange={(e) =>
                setForm({
                  ...form,
                  paymentAmount: sanitizeNumberInput(e.target.value, { allowNegative: false }),
                })
              }
              className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white disabled:opacity-50"
            />
          </div>
        </div>

        {form.status !== 'CANCELLED' && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
            <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.deductFromCredit}
                onChange={(e) => setForm({ ...form, deductFromCredit: e.target.checked })}
                className="rounded border-slate-300 text-[#3CB371]"
              />
              Also minus this settlement from Record Total Credit
            </label>
            <div className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-500 pl-5">
              <span>
                Pending after payment:{' '}
                <strong className="text-amber-600">{formatCurrency(projectedRemaining, settings)}</strong>
              </span>
              <span>
                Credit after deduction:{' '}
                <strong className="text-[#2E8B57]">{formatNumber(projectedCredit, settings)}</strong>
              </span>
            </div>
          </div>
        )}

        {Array.isArray(record.partnerSplits) && record.partnerSplits.length > 1 && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Cash / Settlement Handled By
            </label>
            <select
              value={form.handledByPartnerId}
              onChange={(e) => setForm({ ...form, handledByPartnerId: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="">Company / Admin (Direct)</option>
              {record.partnerSplits.map((sp) => (
                <option key={String(sp.partner)} value={String(sp.partner)}>
                  {sp.partnerNameSnapshot || 'Partner'} ({sp.sharePercentage}%)
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Settlement Notes
          </label>
          <textarea
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="UPI ref, bank transfer ID, token tx hash, or hold reason..."
            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={form.updateRecordRemark}
            onChange={(e) => setForm({ ...form, updateRecordRemark: e.target.checked })}
            className="rounded border-slate-300 text-blue-600"
          />
          Sync record remark badge with settlement status
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
          >
            {saving ? 'Updating...' : 'Save Settlement'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

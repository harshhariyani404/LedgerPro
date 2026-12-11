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

export default function SettlementActionModal({
  open,
  onClose,
  record,
  actionType = null,
  onUpdated,
}) {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();
  const paymentMethodOptions = getMasterOptions('PAYMENT_METHOD');

  const [form, setForm] = useState({
    status: 'SETTLED',
    settlementDate: toInputDateValue(new Date()),
    recordCreatedDate: '',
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
  const isPayUser = record?.payTake?.direction === 'PAY_TO_CLIENT';
  const isTakeUser = record?.payTake?.direction === 'TAKE_FROM_CLIENT';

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
    const shouldDefaultPending =
      record.settlementStatus === 'SETTLED' && Math.abs(record.settledAmount || 0) > 0;
    setForm({
      status: shouldDefaultPending ? 'PENDING' : 'SETTLED',
      settlementDate: toInputDateValue(new Date()),
      recordCreatedDate: record.startDate ? toInputDateValue(record.startDate) : '',
      paymentAmount: shouldDefaultPending ? 0 : rem,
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
  const appliedPayment = Math.min(enteredPayment, remainingPending || enteredPayment);
  const expectedSigned = Number(record?.ourShareAmount || 0);
  const pointsFormula = settings?.calculationConfig?.finalPointsFormula || 'AVAILABLE_MINUS_CREDIT';
  const expectedSign = expectedSigned >= 0 ? 1 : -1;
  const availableDelta =
    pointsFormula === 'CREDIT_MINUS_AVAILABLE'
      ? expectedSign * appliedPayment
      : -expectedSign * appliedPayment;
  const projectedRemaining = Math.max(0, Number((remainingPending - enteredPayment).toFixed(2)));
  const projectedAvailablePoints =
    isPaying && form.deductFromCredit && Math.abs(expectedSigned) >= 0.0001
      ? Number((Number(record.availablePoints || 0) + availableDelta).toFixed(2))
      : Number(record.availablePoints || 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        status: form.status,
        settlementDate: form.settlementDate,
        recordCreatedDate: form.recordCreatedDate || null,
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
      title={
        actionType === 'D'
          ? 'Deposit / Settlement'
          : actionType === 'W'
          ? 'Withdraw / Settlement'
          : 'Update Settlement & Payment Method'
      }
      subtitle={`Record for "${record.username}" (${record.site}) — Share: ${formatCurrency(
        record.ourShareAmount,
        settings
      )}`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Plain-English Payout Summary */}
        <div
          className={`p-3 rounded-2xl border text-xs space-y-2 ${
            isPayUser
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
              : 'bg-[#F0FFF0]/70 dark:bg-[#142D20] border-[#8FBC8F]/40'
          }`}
        >
          <div className="flex items-center justify-between font-bold">
            <span>
              {isPayUser
                ? `User Gets ${formatCurrency(remainingPending, settings)} from Partners`
                : isTakeUser
                ? `Partners Get ${formatCurrency(remainingPending, settings)} from User`
                : `Share: ${formatCurrency(expectedAbs, settings)}`}
            </span>
            <span className="font-mono text-slate-600 dark:text-slate-300">
              CR: {formatNumber(record.totalCredit || 0, settings)} • Pts:{' '}
              {formatNumber(record.availablePoints || 0, settings)}
            </span>
          </div>
          {Array.isArray(record.partnerSplits) && record.partnerSplits.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {record.partnerSplits.map((sp, i) => (
                <span
                  key={`${sp.partner || i}`}
                  className="px-2 py-0.5 rounded bg-white dark:bg-[#0F2419] border border-slate-200 dark:border-slate-700 text-[11px]"
                >
                  {sp.partnerNameSnapshot || 'Partner'} ({sp.sharePercentage}%):{' '}
                  <strong>
                    {isPayUser ? 'Pays' : 'Gets'}{' '}
                    {formatCurrency(Math.abs(sp.remainingShareAmount ?? sp.shareAmount ?? 0), settings)}
                  </strong>
                </span>
              ))}
            </div>
          )}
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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Settled Date *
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
              Record Date <span className="text-[10px] font-normal text-slate-400">(Optional)</span>
            </label>
            <input
              type="date"
              value={form.recordCreatedDate}
              onChange={(e) => setForm({ ...form, recordCreatedDate: e.target.value })}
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
              {isPayUser
                ? 'Deduct paid winnings from User Current Pts after settling (keeps CR unchanged)'
                : 'Revive paid tokens into User Current Pts after settling (keeps CR unchanged)'}
            </label>
            <div className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-500 pl-5">
              <span>
                Pending after settlement:{' '}
                <strong className="text-amber-600">{formatCurrency(projectedRemaining, settings)}</strong>
              </span>
              <span>
                New Current Pts:{' '}
                <strong className="text-[#2E8B57]">
                  {formatNumber(projectedAvailablePoints, settings)}
                </strong>{' '}
                <span className="text-slate-400">(CR: {formatNumber(record.totalCredit || 0, settings)})</span>
              </span>
            </div>
          </div>
        )}

        {Array.isArray(record.partnerSplits) && record.partnerSplits.length > 1 && (
          <div className="space-y-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Who Collected / Paid Client Cash?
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
            {form.handledByPartnerId && isPaying && enteredPayment > 0 && (
              <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-700 dark:text-indigo-300 space-y-1">
                <div className="font-bold">Partner-to-Partner Adjustment After This Settlement:</div>
                {(() => {
                  const handlerSplit = record.partnerSplits.find(
                    (sp) => String(sp.partner) === String(form.handledByPartnerId)
                  );
                  const handlerName = handlerSplit?.partnerNameSnapshot || 'Partner';
                  const ratioNow = expectedAbs > 0 ? Math.min(1, enteredPayment / expectedAbs) : 0;
                  return record.partnerSplits
                    .filter((sp) => String(sp.partner) !== String(form.handledByPartnerId))
                    .map((sp) => {
                      const shareAmt = Number((Math.abs(sp.shareAmount || 0) * ratioNow).toFixed(2));
                      if (shareAmt < 0.01) return null;
                      return (
                        <div key={String(sp.partner)} className="font-semibold">
                          •{' '}
                          {isPayUser
                            ? `${sp.partnerNameSnapshot || 'Partner'} has to pay ${handlerName} ${formatCurrency(
                                shareAmt,
                                settings
                              )}`
                            : `${handlerName} has to pay ${sp.partnerNameSnapshot || 'Partner'} ${formatCurrency(
                                shareAmt,
                                settings
                              )}`}
                        </div>
                      );
                    });
                })()}
              </div>
            )}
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

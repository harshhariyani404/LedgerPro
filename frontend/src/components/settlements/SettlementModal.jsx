import React, { useState, useEffect } from 'react';
import { api, getApiErrorMessage } from '../../services/api';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, toInputDateValue, sanitizeNumberInput } from '../../utils/formatters';
import Modal from '../common/Modal';

export default function SettlementModal({ open, onClose, record, onUpdated }) {
  const { settings } = useSettings();
  const toast = useToast();

  const [form, setForm] = useState({
    status: 'SETTLED',
    settlementDate: toInputDateValue(new Date()),
    settledAmount: '',
    notes: '',
    updateRecordRemark: true,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !record) return;
    const nextStatus = record.settlementStatus === 'SETTLED' ? 'PENDING' : 'SETTLED';
    setForm({
      status: nextStatus,
      settlementDate: toInputDateValue(new Date()),
      settledAmount:
        nextStatus === 'SETTLED' ? String(record.ourShareAmount ?? 0) : '0',
      notes: record.settlementNotes || '',
      updateRecordRemark: true,
    });
  }, [open, record]);

  const handleStatusChange = (nextStatus) => {
    setForm((f) => ({
      ...f,
      status: nextStatus,
      settledAmount:
        nextStatus === 'SETTLED' ? String(record?.ourShareAmount ?? 0) : '0',
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!record) return;
    setSaving(true);
    try {
      await api.post(`/settlements/record/${record._id}`, {
        status: form.status,
        settlementDate: form.settlementDate,
        settledAmount: Number(form.settledAmount || 0),
        notes: form.notes.trim(),
        updateRecordRemark: form.updateRecordRemark,
      });
      toast.success(`Settlement updated to ${form.status}.`);
      onUpdated?.();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update settlement.'));
    } finally {
      setSaving(false);
    }
  };

  if (!record) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Update Settlement Status"
      subtitle={`${record.username} • Calculated Share: ${formatCurrency(record.ourShareAmount, settings)}`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Settlement Status *
            </label>
            <select
              value={form.status}
              onChange={(e) => handleStatusChange(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="SETTLED">SETTLED</option>
              <option value="PENDING">PENDING</option>
              <option value="HOLD">HOLD</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Settlement Date *
            </label>
            <input
              type="date"
              required
              value={form.settlementDate}
              onChange={(e) => setForm((f) => ({ ...f, settlementDate: e.target.value }))}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Actual Settled Amount
          </label>
          <input
            type="text"
            inputMode="decimal"
            disabled={form.status !== 'SETTLED'}
            value={form.settledAmount}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                settledAmount: sanitizeNumberInput(e.target.value, { allowNegative: false }),
              }))
            }
            className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white disabled:opacity-50"
          />
          <p className="text-[11px] text-slate-400 mt-1">
            Tracked separately from the calculated share amount ({formatCurrency(record.ourShareAmount, settings)}).
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Settlement Notes
          </label>
          <textarea
            rows={2}
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            placeholder="Payment reference, bank/UPI note, or hold reason..."
            className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={form.updateRecordRemark}
            onChange={(e) => setForm((f) => ({ ...f, updateRecordRemark: e.target.checked }))}
            className="rounded border-slate-300 text-indigo-600"
          />
          Sync record Remark column to match settlement status
        </label>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-300 dark:border-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
          >
            {saving ? 'Updating...' : 'Save Settlement'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

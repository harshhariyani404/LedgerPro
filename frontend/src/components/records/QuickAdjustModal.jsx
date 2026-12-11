import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import { api, getApiErrorMessage } from '../../services/api';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import { formatNumber, sanitizeNumberInput } from '../../utils/formatters';

export default function QuickAdjustModal({ target, onClose, onSaved }) {
  const { settings } = useSettings();
  const toast = useToast();

  const record = target?.record || null;
  const mode = target?.mode || 'D';
  const isDepositMode = mode === 'D';

  const [creditDelta, setCreditDelta] = useState('');
  const [alsoAdjustAvailable, setAlsoAdjustAvailable] = useState(true);
  const [availablePoints, setAvailablePoints] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!record) return;
    setCreditDelta('');
    setAlsoAdjustAvailable(true);
    setAvailablePoints(String(record.availablePoints ?? 0));
    setNotes(record.notes || '');
  }, [record, mode]);

  if (!record) return null;

  const currentCredit = Number(record.totalCredit || 0);
  const baseAvail = Number(availablePoints === '' ? record.availablePoints || 0 : availablePoints);
  const deltaNum = Math.abs(Number(creditDelta || 0));
  const projectedCredit = isDepositMode
    ? currentCredit + deltaNum
    : Math.max(0, currentCredit - deltaNum);
  const projectedAvail = alsoAdjustAvailable
    ? isDepositMode
      ? baseAvail + deltaNum
      : Math.max(0, baseAvail - deltaNum)
    : baseAvail;
  const projectedPL = projectedAvail - projectedCredit;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post(`/records/${record._id}/adjust`, {
        mode,
        creditDelta: deltaNum,
        alsoAdjustAvailable,
        availablePoints: availablePoints === '' ? record.availablePoints : Number(availablePoints),
        notes: notes.trim(),
      });
      toast.success(
        isDepositMode
          ? `Added tokens for "${record.username}"`
          : `Updated points for "${record.username}"`
      );
      onSaved?.();
      onClose?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to adjust account.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(record)}
      onClose={onClose}
      title={
        isDepositMode
          ? `D — Give Tokens (${record.username})`
          : `W — Update Pts / Withdraw (${record.username})`
      }
      subtitle={`Site: ${record.site} • CR: ${formatNumber(currentCredit, settings)} • Current Pts: ${formatNumber(
        record.availablePoints || 0,
        settings
      )}`}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 rounded-xl bg-[#F0FFF0]/70 dark:bg-[#142D20] border border-[#8FBC8F]/40 grid grid-cols-3 gap-2 text-xs">
          <div>
            <span className="text-slate-500 block">New CR</span>
            <strong className="font-mono">{formatNumber(projectedCredit, settings)}</strong>
          </div>
          <div>
            <span className="text-slate-500 block">New Pts</span>
            <strong className="font-mono">{formatNumber(projectedAvail, settings)}</strong>
          </div>
          <div className="text-right">
            <span className="text-slate-500 block">New P/L</span>
            <strong
              className={`font-mono ${
                projectedPL > 0 ? 'text-amber-600' : projectedPL < 0 ? 'text-[#2E8B57]' : ''
              }`}
            >
              {projectedPL > 0 ? `+${formatNumber(projectedPL, settings)}` : formatNumber(projectedPL, settings)}
            </strong>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">
            {isDepositMode ? 'Give Credit Tokens (+)' : 'Withdraw Credit Tokens (-) [Optional]'}
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={creditDelta}
            onChange={(e) =>
              setCreditDelta(sanitizeNumberInput(e.target.value, { allowNegative: false }))
            }
            placeholder="0"
            className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 mt-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={alsoAdjustAvailable}
              onChange={(e) => setAlsoAdjustAvailable(e.target.checked)}
              className="rounded border-slate-300 text-[#3CB371]"
            />
            {isDepositMode
              ? 'Also add these tokens to Current Pts in ID'
              : 'Also subtract withdrawn tokens from Current Pts'}
          </label>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Current Points in ID (pts)</label>
          <input
            type="text"
            inputMode="decimal"
            value={availablePoints}
            onChange={(e) => setAvailablePoints(sanitizeNumberInput(e.target.value))}
            className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional note"
          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
        />

        <div className="flex justify-end gap-2 pt-1">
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
            className={`px-4 py-2 text-xs font-semibold rounded-xl text-white ${
              isDepositMode ? 'bg-[#3CB371] hover:bg-[#2E8B57]' : 'bg-rose-600 hover:bg-rose-700'
            } disabled:opacity-50`}
          >
            {saving ? 'Saving...' : isDepositMode ? 'Save Deposit' : 'Save Update'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

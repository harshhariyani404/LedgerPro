import React, { useState, useEffect } from 'react';
import { Trash2 } from 'lucide-react';
import Modal from '../common/Modal';
import PartnerSearchPicker from '../partners/PartnerSearchPicker';
import { useSettings } from '../../context/SettingsContext';
import { api, getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import {
  computeEqualSplits,
  isEqualSplitGroup,
  getRemainingSharePercentage,
  toAutoUsername,
  sanitizeNumberInput,
} from '../../utils/formatters';

export default function ClientFormModal({ open, onClose, initialClient, onSaved }) {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();

  const typeOptions = getMasterOptions('TYPE');
  const accountTypeOptions = getMasterOptions('ACCOUNT_TYPE');
  const siteOptions = getMasterOptions('SITE');
  const remarkOptions = getMasterOptions('REMARK');

  const [partnersList, setPartnersList] = useState([]);
  const [autoSplit, setAutoSplit] = useState(true);
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [form, setForm] = useState({
    clientName: '',
    username: '',
    defaultType: '',
    defaultAccountType: '',
    defaultSite: '',
    defaultSharePercentage: 100,
    defaultRemark: '',
    partners: [],
    notes: '',
    status: 'active',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    api
      .get('/partners/options')
      .then((res) => setPartnersList(res.data?.data || []))
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (initialClient) {
      const initialAttached =
        Array.isArray(initialClient.attachedPartners) && initialClient.attachedPartners.length > 0
          ? initialClient.attachedPartners.map((p) => ({
              partnerId: p.partnerId,
              partnerName: p.partnerName || '',
              username: p.username || '',
              sharePercentage: p.sharePercentage ?? 0,
            }))
          : initialClient.partner
          ? [
              {
                partnerId: initialClient.partner?._id || initialClient.partner,
                partnerName: initialClient.partner?.partnerName || '',
                username: initialClient.partner?.username || '',
                sharePercentage: initialClient.partnerSharePercentage ?? 0,
              },
            ]
          : [];

      setAutoSplit(isEqualSplitGroup(initialAttached, 100));
      setUsernameEdited(true);
      setForm({
        clientName: initialClient.clientName || '',
        username: initialClient.username || '',
        defaultType: initialClient.defaultType || '',
        defaultAccountType: initialClient.defaultAccountType || '',
        defaultSite: initialClient.defaultSite || '',
        defaultSharePercentage: initialClient.defaultSharePercentage ?? settings.defaultSharePercentage ?? 100,
        defaultRemark: initialClient.defaultRemark || '',
        partners: initialAttached,
        notes: initialClient.notes || '',
        status: initialClient.status || 'active',
      });
    } else {
      setAutoSplit(true);
      setUsernameEdited(false);
      setForm({
        clientName: '',
        username: '',
        defaultType: typeOptions[0]?.label || '',
        defaultAccountType: accountTypeOptions[0]?.label || '',
        defaultSite: siteOptions[0]?.label || '',
        defaultSharePercentage: settings.defaultSharePercentage ?? 100,
        defaultRemark: remarkOptions.find((r) => r.code === 'PENDING')?.label || remarkOptions[0]?.label || 'PENDING',
        partners: [],
        notes: '',
        status: 'active',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialClient]);

  const addPartnerRow = (partnerObj) => {
    if (!partnerObj?._id) return;
    setForm((prev) => {
      if (prev.partners.some((p) => p.partnerId === partnerObj._id)) return prev;
      const nextRows = [
        ...prev.partners,
        {
          partnerId: partnerObj._id,
          sharePercentage: autoSplit ? 0 : getRemainingSharePercentage(prev.partners, 100),
        },
      ];
      return {
        ...prev,
        partners: autoSplit ? computeEqualSplits(nextRows, 100) : nextRows,
      };
    });
  };

  const updatePartnerRow = (idx, field, val) => {
    if (field === 'sharePercentage') setAutoSplit(false);
    setForm((prev) => {
      const next = [...prev.partners];
      if (field === 'partnerId') {
        next[idx] = {
          ...next[idx],
          partnerId: val,
        };
      } else {
        next[idx] = { ...next[idx], sharePercentage: val };
      }
      return { ...prev, partners: next };
    });
  };

  const removePartnerRow = (idx) => {
    setForm((prev) => {
      const nextRows = prev.partners.filter((_, i) => i !== idx);
      return {
        ...prev,
        partners: autoSplit ? computeEqualSplits(nextRows, 100) : nextRows,
      };
    });
  };

  const handleAutoSplitClick = () => {
    setAutoSplit(true);
    setForm((prev) => ({
      ...prev,
      partners: computeEqualSplits(prev.partners, 100),
    }));
  };

  const siteKeys = new Set(
    siteOptions.flatMap((s) => [
      String(s.label || '').trim().toLowerCase(),
      String(s.label || '').trim().toLowerCase().replace(/\s+/g, '_'),
      String(s.code || '').trim().toLowerCase(),
    ]).filter(Boolean)
  );
  const selectablePartners = partnersList.filter((p) => {
    const nameKey = String(p.partnerName || '').trim().toLowerCase();
    const userKey = String(p.username || '').trim().toLowerCase();
    return !siteKeys.has(nameKey) && !siteKeys.has(nameKey.replace(/\s+/g, '_')) && !siteKeys.has(userKey);
  });

  const totalPartnerPct = Number(
    form.partners.reduce((sum, p) => sum + Number(p.sharePercentage || 0), 0).toFixed(2)
  );
  const isMasterAccount = String(form.defaultAccountType || '').trim().toLowerCase() === 'master';
  const partnerSplitMismatch =
    form.partners.length > 0 &&
    (isMasterAccount ? totalPartnerPct > 100.01 : Math.abs(totalPartnerPct - 100) >= 0.01);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (partnerSplitMismatch) {
      toast.error(
        isMasterAccount
          ? `Combined partner share percentages cannot exceed 100% (currently ${totalPartnerPct}%).`
          : `Combined partner share percentages must equal 100% (currently ${totalPartnerPct}%).`
      );
      return;
    }
    setSaving(true);
    try {
      const cleanPartners = form.partners
        .filter((p) => p.partnerId)
        .map((p) => ({
          partnerId: p.partnerId,
          sharePercentage: Number(p.sharePercentage || 0),
        }));

      const payload = {
        clientName: form.clientName.trim(),
        username: form.username.trim(),
        defaultType: form.defaultType,
        defaultAccountType: form.defaultAccountType,
        defaultSite: form.defaultSite,
        defaultSharePercentage: Number(form.defaultSharePercentage),
        defaultRemark: form.defaultRemark,
        partners: cleanPartners,
        notes: form.notes.trim(),
        status: form.status,
      };
      if (initialClient?._id) {
        await api.put(`/clients/${initialClient._id}`, payload);
        toast.success(`Updated client "${form.clientName}"`);
      } else {
        await api.post('/clients', payload);
        toast.success(`Created client "${form.clientName}"`);
      }
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save client.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialClient ? 'Edit Client Profile' : 'Add New Client'}
      subtitle="Configure client defaults and attach one or multiple partners."
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Client Name *
            </label>
            <input
              type="text"
              required
              value={form.clientName}
              onChange={(e) => {
                const nextName = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  clientName: nextName,
                  username: usernameEdited ? prev.username : toAutoUsername(nextName),
                }));
              }}
              placeholder="e.g., Apex Gaming Group"
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Username *
            </label>
            <input
              type="text"
              required
              value={form.username}
              onChange={(e) => {
                setUsernameEdited(true);
                setForm({ ...form, username: e.target.value });
              }}
              placeholder="e.g., apex_01"
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Type
            </label>
            <select
              value={form.defaultType}
              onChange={(e) => setForm({ ...form, defaultType: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">-- None --</option>
              {typeOptions.map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Account Type
            </label>
            <select
              value={form.defaultAccountType}
              onChange={(e) => setForm({ ...form, defaultAccountType: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">-- None --</option>
              {accountTypeOptions.map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Site
            </label>
            <select
              value={form.defaultSite}
              onChange={(e) => setForm({ ...form, defaultSite: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">-- None --</option>
              {siteOptions.map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Share (%) *
            </label>
            <input
              type="text"
              inputMode="decimal"
              required
              value={form.defaultSharePercentage}
              onChange={(e) =>
                setForm({
                  ...form,
                  defaultSharePercentage: sanitizeNumberInput(e.target.value, { allowNegative: false }),
                })
              }
              className="w-full px-3.5 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Remark
            </label>
            <select
              value={form.defaultRemark}
              onChange={(e) => setForm({ ...form, defaultRemark: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">-- None --</option>
              {remarkOptions.map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Status
            </label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        </div>

        {/* Multiple Attached Partners */}
        <div className="p-4 rounded-2xl bg-[#F0FFF0]/70 dark:bg-[#091510] border border-[#8FBC8F]/45 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
                Attached Partners ({form.partners.length})
              </div>
              <div className="text-[11px] text-slate-500">
                Total Partner Share:{' '}
                <strong className={partnerSplitMismatch ? 'text-rose-600' : 'text-[#2E8B57]'}>
                  {totalPartnerPct}%
                </strong>{' '}
                {form.partners.length > 0 &&
                  (isMasterAccount
                    ? totalPartnerPct > 100.01
                      ? `(cannot exceed 100% — ${Number((totalPartnerPct - 100).toFixed(2))}% over)`
                      : '(Optional for Master — up to 100%)'
                    : partnerSplitMismatch
                    ? `(must equal 100% — ${
                        totalPartnerPct < 100
                          ? `${Number((100 - totalPartnerPct).toFixed(2))}% left`
                          : `${Number((totalPartnerPct - 100).toFixed(2))}% over`
                      })`
                    : '✓ 100% split complete')}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {form.partners.length > 1 && (
                <button
                  type="button"
                  onClick={handleAutoSplitClick}
                  className="px-2.5 py-1.5 rounded-xl border border-[#8FBC8F] bg-white text-[#2E8B57] text-xs font-semibold hover:bg-[#F0FFF0]"
                >
                  Auto Split Equally
                </button>
              )}
              <PartnerSearchPicker
                partnersList={selectablePartners}
                usedPartnerIds={form.partners.map((p) => p.partnerId)}
                onSelect={addPartnerRow}
                buttonSize="md"
              />
            </div>
          </div>

          {form.partners.length === 0 ? (
            <p className="text-xs text-slate-400">
              No partners attached to this client yet.
            </p>
          ) : (
            <div className="space-y-2">
              {form.partners.map((row, idx) => (
                <div key={`${row.partnerId}-${idx}`} className="flex items-center gap-2">
                  <select
                    value={row.partnerId}
                    onChange={(e) => updatePartnerRow(idx, 'partnerId', e.target.value)}
                    className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800"
                  >
                    {row.partnerId && !selectablePartners.some((p) => p._id === row.partnerId) && (
                      <option value={row.partnerId}>
                        {row.partnerName || 'Site'} {row.username ? `(${row.username})` : ''}
                      </option>
                    )}
                    {selectablePartners.map((p) => (
                      <option
                        key={p._id}
                        value={p._id}
                        disabled={form.partners.some((other, i) => i !== idx && other.partnerId === p._id)}
                      >
                        {p.partnerName} ({p.username})
                      </option>
                    ))}
                  </select>
                  <div className="w-28 relative">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={row.sharePercentage}
                      onChange={(e) =>
                        updatePartnerRow(
                          idx,
                          'sharePercentage',
                          sanitizeNumberInput(e.target.value, { allowNegative: false })
                        )
                      }
                      className="w-full px-3 py-2 pr-6 text-xs font-mono rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removePartnerRow(idx)}
                    className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {initialClient && (
            <p className="text-[11px] text-slate-500 pt-1">
              Partner changes apply only to future new records — past transactions and settled records stay unchanged, and the change date will be saved in Client History.
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Notes
          </label>
          <textarea
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Agreement terms, credit limit notes..."
            className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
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
            disabled={saving || partnerSplitMismatch}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white disabled:opacity-50"
          >
            {saving ? 'Saving...' : initialClient ? 'Save Client' : 'Create Client'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import { api, getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { toAutoUsername } from '../../utils/formatters';

export default function PartnerFormModal({ open, onClose, initialPartner, onSaved }) {
  const toast = useToast();

  const [usernameEdited, setUsernameEdited] = useState(false);
  const [form, setForm] = useState({
    partnerName: '',
    username: '',
    phone: '',
    notes: '',
    status: 'active',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialPartner) {
      setUsernameEdited(true);
      setForm({
        partnerName: initialPartner.partnerName || '',
        username: initialPartner.username || '',
        phone: initialPartner.phone || '',
        notes: initialPartner.notes || '',
        status: initialPartner.status || 'active',
      });
    } else {
      setUsernameEdited(false);
      setForm({
        partnerName: '',
        username: '',
        phone: '',
        notes: '',
        status: 'active',
      });
    }
  }, [open, initialPartner]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form };
      if (initialPartner?._id) {
        await api.put(`/partners/${initialPartner._id}`, payload);
        toast.success(`Updated partner "${form.partnerName}"`);
      } else {
        await api.post('/partners', payload);
        toast.success(`Created partner "${form.partnerName}"`);
      }
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save partner.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialPartner ? 'Edit Partner' : 'Add New Partner'}
      subtitle="Assign partners to clients to automatically calculate partner payouts."
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Partner Name *
            </label>
            <input
              type="text"
              required
              value={form.partnerName}
              onChange={(e) => {
                const nextName = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  partnerName: nextName,
                  username: usernameEdited ? prev.username : toAutoUsername(nextName),
                }));
              }}
              placeholder="e.g., Rahul Sharma"
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Partner Code / Username *
            </label>
            <input
              type="text"
              required
              value={form.username}
              onChange={(e) => {
                setUsernameEdited(true);
                setForm({ ...form, username: e.target.value });
              }}
              placeholder="e.g., partner_rahul"
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Phone / Contact
            </label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="Optional"
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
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
              <option value="archived">Archived</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Notes
          </label>
          <textarea
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Commission agreement or payout schedule..."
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
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white disabled:opacity-50"
          >
            {saving ? 'Saving...' : initialPartner ? 'Save Partner' : 'Create Partner'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

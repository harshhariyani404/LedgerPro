import React, { useState, useEffect, useCallback } from 'react';
import { Gift, Plus, Search, Edit3, Trash2, RotateCcw } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency, formatDate, sanitizeNumberInput, toInputDateValue } from '../utils/formatters';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';
import ConfirmDialog from '../components/common/ConfirmDialog';
import Modal from '../components/common/Modal';

export default function BonusPage() {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();
  const siteOptions = getMasterOptions('SITE');

  const [bonuses, setBonuses] = useState([]);
  const [summary, setSummary] = useState({ totalAmount: 0, count: 0 });
  const [partners, setPartners] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    search: '',
    partnerId: '',
    clientId: '',
    startDate: '',
    endDate: '',
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBonus, setEditingBonus] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    bonusDate: toInputDateValue(new Date()),
    partnerId: '',
    clientId: '',
    username: '',
    site: '',
    bonusType: '',
    amount: '',
    notes: '',
  });

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get('/partners/options'),
      api.get('/clients/options', { params: { includeInactive: 'true' } }),
    ])
      .then(([pRes, cRes]) => {
        setPartners(pRes.data?.data || []);
        setClients(cRes.data?.data || []);
      })
      .catch(() => {});
  }, []);

  const fetchBonuses = useCallback(async () => {
    setLoading(true);
    try {
      const cleanParams = { limit: 100 };
      Object.entries(filters).forEach(([k, v]) => {
        if (v && String(v).trim()) cleanParams[k] = String(v).trim();
      });
      const res = await api.get('/bonuses', { params: cleanParams });
      setBonuses(res.data?.data?.items || []);
      setSummary(res.data?.data?.summary || { totalAmount: 0, count: 0 });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load bonus entries.'));
    } finally {
      setLoading(false);
    }
  }, [filters, toast]);

  useEffect(() => {
    const t = setTimeout(fetchBonuses, 180);
    return () => clearTimeout(t);
  }, [fetchBonuses]);

  const openCreateModal = () => {
    setEditingBonus(null);
    setForm({
      bonusDate: toInputDateValue(new Date()),
      partnerId: partners[0]?._id || '',
      clientId: '',
      username: '',
      site: '',
      bonusType: '',
      amount: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (b) => {
    setEditingBonus(b);
    setForm({
      bonusDate: toInputDateValue(b.bonusDate || new Date()),
      partnerId: b.partner?._id || b.partner || '',
      clientId: b.client?._id || b.client || '',
      username: b.usernameSnapshot || '',
      site: b.site || '',
      bonusType: b.bonusType || '',
      amount: String(b.amount ?? ''),
      notes: b.notes || '',
    });
    setModalOpen(true);
  };

  const handleClientSelect = (clientId) => {
    const found = clients.find((c) => c._id === clientId);
    setForm((prev) => ({
      ...prev,
      clientId,
      username: found ? found.username : '',
      site: found?.defaultSite || prev.site,
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.partnerId) {
      toast.error('Please select a Partner.');
      return;
    }
    if (!form.clientId && !form.username.trim()) {
      toast.error('Please select a Client or enter a Username.');
      return;
    }
    if (!Number(form.amount) || Number(form.amount) <= 0) {
      toast.error('Bonus amount must be greater than 0.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        bonusDate: form.bonusDate,
        partnerId: form.partnerId,
        clientId: form.clientId || null,
        username: form.username.trim(),
        site: form.site.trim(),
        bonusType: form.bonusType.trim(),
        amount: Number(form.amount),
        notes: form.notes.trim(),
      };
      if (editingBonus) {
        await api.put(`/bonuses/${editingBonus._id}`, payload);
        toast.success('Bonus entry updated.');
      } else {
        await api.post('/bonuses', payload);
        toast.success('Bonus entry recorded.');
      }
      setModalOpen(false);
      fetchBonuses();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save bonus entry.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/bonuses/${deleteTarget._id}`);
      toast.success('Bonus entry deleted.');
      setDeleteTarget(null);
      fetchBonuses();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete bonus entry.'));
    } finally {
      setDeleting(false);
    }
  };

  const hasFilters = Boolean(
    filters.search || filters.partnerId || filters.clientId || filters.startDate || filters.endDate
  );

  return (
    <div className="space-y-5">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#2E8B57] text-white rounded-2xl p-5 shadow-sm">
          <div className="text-xs font-medium text-[#F0FFF0]/85">Total Bonus Given</div>
          <div className="text-2xl font-bold mt-1.5 tabular-nums">
            {formatCurrency(summary.totalAmount || 0, settings)}
          </div>
          <div className="text-[11px] text-[#F0FFF0]/80 mt-1">
            Display-only partner → client bonus log
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
          <div className="text-xs font-medium text-slate-500">Total Entries</div>
          <div className="text-2xl font-bold mt-1.5 tabular-nums">{summary.count || 0}</div>
          <div className="text-[11px] text-slate-400 mt-1">Manual bonus transactions</div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#2E8B57] dark:text-[#8FBC8F]">
              Ledger Isolation
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Bonus entries are strictly informational and do not change client CR, Points, Share, or Lena/Dena settlements.
            </p>
          </div>
        </div>
      </div>

      {/* Filter & Action Bar */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="w-4 h-4 text-[#2E8B57]/70 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
              placeholder="Search partner, client, label, notes..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
            />
          </div>
          <select
            value={filters.partnerId}
            onChange={(e) => setFilters((f) => ({ ...f, partnerId: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          >
            <option value="">All Partners</option>
            {partners.map((p) => (
              <option key={p._id} value={p._id}>
                {p.partnerName} ({p.username})
              </option>
            ))}
          </select>
          <select
            value={filters.clientId}
            onChange={(e) => setFilters((f) => ({ ...f, clientId: e.target.value }))}
            className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
          >
            <option value="">All Clients</option>
            {clients.map((c) => (
              <option key={c._id} value={c._id}>
                {c.clientName}{c.status === 'inactive' ? ' (Inactive)' : ''}
              </option>
            ))}
          </select>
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
          {hasFilters && (
            <button
              type="button"
              onClick={() =>
                setFilters({ search: '', partnerId: '', clientId: '', startDate: '', endDate: '' })
              }
              className="px-2.5 py-1.5 rounded-xl border border-[#8FBC8F]/45 text-xs font-medium hover:bg-[#F0FFF0] flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Add Bonus
        </button>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading bonus transactions..." />
        ) : bonuses.length === 0 ? (
          <EmptyState
            icon={Gift}
            title="No bonus entries yet"
            description="Record manual bonus amounts given by any partner to a client."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 rounded-xl bg-[#3CB371] text-white text-xs font-semibold"
              >
                + Add First Bonus
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Date</th>
                  <th className="px-4 py-3 text-left font-semibold">Partner</th>
                  <th className="px-4 py-3 text-left font-semibold">Client / User</th>
                  <th className="px-4 py-3 text-left font-semibold">Site</th>
                  <th className="px-4 py-3 text-left font-semibold">Bonus Label</th>
                  <th className="px-4 py-3 text-right font-semibold">Bonus Amount</th>
                  <th className="px-4 py-3 text-left font-semibold">Notes</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                {bonuses.map((b) => (
                  <tr key={b._id} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                      {formatDate(b.bonusDate, settings?.dateFormat)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {b.partner?.partnerName || b.partnerNameSnapshot || 'Partner'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {b.client?.clientName || b.clientNameSnapshot || b.usernameSnapshot}
                        </span>
                        {b.client?.status === 'inactive' && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                            Inactive
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">{b.usernameSnapshot}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{b.site || '—'}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] dark:bg-[#173526] text-[#2E8B57] dark:text-[#8FBC8F] border border-[#8FBC8F]/40">
                        {b.bonusType || 'Bonus'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-[#2E8B57]">
                      {formatCurrency(b.amount, settings)}
                    </td>
                    <td className="px-4 py-3 text-slate-500 max-w-xs truncate">{b.notes || '—'}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(b)}
                          title="Edit Bonus"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(b)}
                          title="Delete Bonus"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Bonus Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingBonus ? 'Edit Bonus Entry' : 'Add Partner Bonus'}
        subtitle="Manual record of a bonus given by a partner to a client (display only)."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Date *</label>
              <input
                type="date"
                required
                value={form.bonusDate}
                onChange={(e) => setForm({ ...form, bonusDate: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Partner (Giving Bonus) *</label>
              <select
                required
                value={form.partnerId}
                onChange={(e) => setForm({ ...form, partnerId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="">-- Select Partner --</option>
                {partners.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.partnerName} ({p.username})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={`grid grid-cols-1 ${form.clientId ? '' : 'sm:grid-cols-2'} gap-3`}>
            <div>
              <label className="block text-xs font-semibold mb-1">Client (Receiving Bonus)</label>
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
                  placeholder="Client username"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Bonus Amount *</label>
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
                placeholder="e.g., 5000"
                className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Bonus Label</label>
              <input
                type="text"
                value={form.bonusType}
                onChange={(e) => setForm({ ...form, bonusType: e.target.value })}
                placeholder="e.g., Welcome Bonus"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Site</label>
              <select
                value={form.site}
                onChange={(e) => setForm({ ...form, site: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="">-- Optional --</option>
                {siteOptions.map((o) => (
                  <option key={o._id} value={o.label}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Notes</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Optional reference or reason..."
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingBonus ? 'Update Bonus' : 'Save Bonus'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        variant="danger"
        title="Delete Bonus Entry"
        message={`Delete bonus of ${formatCurrency(deleteTarget?.amount || 0, settings)} from "${deleteTarget?.partnerNameSnapshot}" to "${deleteTarget?.usernameSnapshot}"?`}
        confirmText="Delete"
      />
    </div>
  );
}

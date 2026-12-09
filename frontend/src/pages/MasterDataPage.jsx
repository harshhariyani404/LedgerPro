import React, { useState } from 'react';
import {
  Plus,
  Edit3,
  Trash2,
  ArrowUp,
  ArrowDown,
  Power,
  Tag,
  X,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { toAutoMasterCode, sanitizeNumberInput } from '../utils/formatters';
import Modal from '../components/common/Modal';
import ConfirmDialog from '../components/common/ConfirmDialog';
import EmptyState from '../components/common/EmptyState';

const CATEGORIES = [
  { id: 'TYPE', label: 'Types', description: 'Game or category options (e.g., All Games, Individual Game)' },
  { id: 'ACCOUNT_TYPE', label: 'Account Types', description: 'Account tier designations (e.g., USER, ADMIN)' },
  { id: 'SITE', label: 'Sites', description: 'Platforms or websites (e.g., ONS777)' },
  { id: 'REMARK', label: 'Remarks', description: 'Settlement and workflow statuses (e.g., SETTLE, PENDING, HOLD)' },
  { id: 'PAYMENT_METHOD', label: 'Payment Methods', description: 'Money or token receipt/payout methods (e.g., Cash, UPI, Bank, Token)' },
];

export default function MasterDataPage() {
  const { masterData, refreshMasterData } = useSettings();
  const toast = useToast();

  const [activeCategory, setActiveCategory] = useState('TYPE');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState({
    label: '',
    code: '',
    color: 'blue',
    description: '',
    percentage: '',
    subOptions: [],
    isActive: true,
  });
  const [subOptionInput, setSubOptionInput] = useState('');
  const [codeEdited, setCodeEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const items = masterData
    .filter((i) => i.category === activeCategory)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  const appendSubOptions = (existing, rawText) => {
    const parts = String(rawText || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return existing;
    const seen = new Set(existing.map((s) => s.toLowerCase()));
    const next = [...existing];
    for (const p of parts) {
      if (!seen.has(p.toLowerCase())) {
        seen.add(p.toLowerCase());
        next.push(p);
      }
    }
    return next;
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setCodeEdited(false);
    setForm({
      label: '',
      code: '',
      color: 'blue',
      description: '',
      percentage: '',
      subOptions: [],
      isActive: true,
    });
    setSubOptionInput('');
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setCodeEdited(true);
    setForm({
      label: item.label,
      code: item.code,
      color: item.color || 'slate',
      description: item.description || '',
      percentage: item.percentage !== null && item.percentage !== undefined ? String(item.percentage) : '',
      subOptions: Array.isArray(item.subOptions) ? item.subOptions : [],
      isActive: item.isActive,
    });
    setSubOptionInput('');
    setModalOpen(true);
  };

  const handleAddSubOption = () => {
    if (!subOptionInput.trim()) return;
    setForm((prev) => ({
      ...prev,
      subOptions: appendSubOptions(prev.subOptions, subOptionInput),
    }));
    setSubOptionInput('');
  };

  const handleRemoveSubOption = (idx) => {
    setForm((prev) => ({
      ...prev,
      subOptions: prev.subOptions.filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const mergedSubOptions = appendSubOptions(form.subOptions, subOptionInput);
      const payload = {
        ...form,
        percentage: form.percentage === '' ? null : Number(form.percentage),
        subOptions: mergedSubOptions,
      };
      if (editingItem) {
        await api.put(`/master-data/${editingItem._id}`, payload);
        toast.success(`Updated "${form.label}"`);
      } else {
        await api.post('/master-data', { ...payload, category: activeCategory });
        toast.success(`Added "${form.label}"`);
      }
      await refreshMasterData();
      setModalOpen(false);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save master data option.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item) => {
    try {
      await api.put(`/master-data/${item._id}`, { isActive: !item.isActive });
      await refreshMasterData();
      toast.success(`"${item.label}" ${!item.isActive ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleMove = async (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= items.length) return;
    const reordered = [...items];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    try {
      await api.put('/master-data/reorder', {
        category: activeCategory,
        orderedIds: reordered.map((i) => i._id),
      });
      await refreshMasterData();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to reorder options.'));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/master-data/${deleteTarget._id}`);
      await refreshMasterData();
      toast.success(`Deleted "${deleteTarget.label}".`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Cannot delete option.'));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const currentCatMeta = CATEGORIES.find((c) => c.id === activeCategory);

  return (
    <div className="space-y-6">
      {/* Category Tabs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {CATEGORIES.map((cat) => {
          const count = masterData.filter((i) => i.category === cat.id).length;
          const active = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`text-left p-4 rounded-2xl border transition-all ${
                active
                  ? 'bg-[#2E8B57] text-white border-[#2E8B57] shadow-sm'
                  : 'bg-white dark:bg-[#0F2419] border-[#8FBC8F]/35 hover:border-[#3CB371]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">{cat.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[#F0FFF0] dark:bg-[#173526] text-[#2E8B57] dark:text-[#8FBC8F]'
                  }`}
                >
                  {count}
                </span>
              </div>
              <p className={`text-[11px] mt-1 line-clamp-1 ${active ? 'text-[#F0FFF0]/85' : 'text-slate-500 dark:text-slate-400'}`}>
                {cat.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Options Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Manage {currentCatMeta?.label}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {currentCatMeta?.description}. Options in use by existing records cannot be deleted (disable instead).
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Add {currentCatMeta?.label.slice(0, -1)}
          </button>
        </div>

        {items.length === 0 ? (
          <EmptyState
            icon={Tag}
            title={`No ${currentCatMeta?.label} configured`}
            description="Add your first dynamic dropdown option."
            action={
              <button
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 rounded-xl bg-[#3CB371] text-white text-xs font-semibold"
              >
                Add Option
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 text-left font-semibold">Order</th>
                  <th className="px-5 py-3 text-left font-semibold">Display Label</th>
                  <th className="px-5 py-3 text-left font-semibold">Code</th>
                  <th className="px-5 py-3 text-right font-semibold">Percentage</th>
                  <th className="px-5 py-3 text-left font-semibold">Description</th>
                  <th className="px-5 py-3 text-center font-semibold">Status</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item, idx) => (
                  <tr key={item._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-1">
                        <span className="w-6 text-xs font-mono text-slate-400">#{idx + 1}</span>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMove(idx, -1)}
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === items.length - 1}
                          onClick={() => handleMove(idx, 1)}
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{item.label}</div>
                      {Array.isArray(item.subOptions) && item.subOptions.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {item.subOptions.map((sub) => (
                            <span
                              key={sub}
                              className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#F0FFF0] dark:bg-[#173526] text-[#2E8B57] dark:text-[#8FBC8F] border border-[#8FBC8F]/40"
                            >
                              {sub}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {item.code}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                      {item.percentage !== null && item.percentage !== undefined ? `${item.percentage}%` : '—'}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {item.description || '—'}
                    </td>
                    <td className="px-5 py-3 text-center">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          item.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                        }`}
                      >
                        {item.isActive ? 'Enabled' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(item)}
                          title={item.isActive ? 'Disable option' : 'Enable option'}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Power className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          title="Edit option"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          title="Delete option"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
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

      {/* Add/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingItem ? `Edit ${currentCatMeta?.label.slice(0, -1)}` : `Add ${currentCatMeta?.label.slice(0, -1)}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Display Label *
            </label>
            <input
              type="text"
              required
              value={form.label}
              onChange={(e) => {
                const nextLabel = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  label: nextLabel,
                  code: codeEdited ? prev.code : toAutoMasterCode(nextLabel),
                }));
              }}
              placeholder="e.g., ONS777 or All Games"
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Code (auto-generated if blank)
            </label>
            <input
              type="text"
              value={form.code}
              onChange={(e) => {
                setCodeEdited(true);
                setForm({ ...form, code: e.target.value.toUpperCase() });
              }}
              placeholder="e.g., ALL_GAMES"
              className="w-full px-3.5 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Percentage (%)
            </label>
            <div className="relative">
              <input
                type="text"
                inputMode="decimal"
                value={form.percentage}
                onChange={(e) =>
                  setForm({
                    ...form,
                    percentage: sanitizeNumberInput(e.target.value, { allowNegative: false }),
                  })
                }
                placeholder="Optional (e.g., 10)"
                className="w-full px-3.5 py-2 pr-8 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                %
              </span>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Description
            </label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Optional description"
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
            />
          </div>
          {activeCategory === 'PAYMENT_METHOD' && (
            <div className="p-3.5 rounded-2xl bg-[#F0FFF0]/70 dark:bg-[#091510] border border-[#8FBC8F]/45 space-y-2.5">
              <div>
                <label className="block text-xs font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
                  Sub-Parts / Sub-Options
                </label>
                <p className="text-[11px] text-slate-500">
                  e.g., Cash → Cash, Havala • Bank Transfer → UPI, IMPS, NEFT, RTGS
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={subOptionInput}
                  onChange={(e) => setSubOptionInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubOption();
                    }
                  }}
                  placeholder="Type sub-part (comma-separated) & press Add"
                  className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
                />
                <button
                  type="button"
                  onClick={handleAddSubOption}
                  className="px-3 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold"
                >
                  Add
                </button>
              </div>
              {form.subOptions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {form.subOptions.map((sub, idx) => (
                    <span
                      key={`${sub}-${idx}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] border border-[#8FBC8F]/45"
                    >
                      {sub}
                      <button
                        type="button"
                        onClick={() => handleRemoveSubOption(idx)}
                        className="text-slate-400 hover:text-rose-500"
                        aria-label={`Remove ${sub}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="rounded border-slate-300 text-blue-600 focus:ring-[#3CB371]"
            />
            Active (visible in dropdowns)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Create Option'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Master Data Option"
        message={`Are you sure you want to delete "${deleteTarget?.label}"? If this option is referenced by existing records or clients, deletion will be blocked to protect historical integrity.`}
        confirmText="Delete Option"
      />
    </div>
  );
}

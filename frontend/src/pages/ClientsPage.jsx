import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Search,
  Edit3,
  Archive,
  RotateCcw,
  Trash2,
  Eye,
  Users,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency, formatNumber } from '../utils/formatters';
import StatusBadge from '../components/common/StatusBadge';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';
import ConfirmDialog from '../components/common/ConfirmDialog';
import ClientFormModal from '../components/clients/ClientFormModal';
import ClientDetailDrawer from '../components/clients/ClientDetailDrawer';

export default function ClientsPage() {
  const { settings } = useSettings();
  const toast = useToast();

  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [formOpen, setFormOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [viewClientId, setViewClientId] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [acting, setActing] = useState(false);

  const fetchClients = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/clients', {
        params: { search: search.trim(), status: statusFilter, limit: 100 },
      });
      setClients(res.data?.data?.items || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load clients.'));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, toast]);

  useEffect(() => {
    const timer = setTimeout(fetchClients, 200);
    return () => clearTimeout(timer);
  }, [fetchClients]);

  const handleConfirm = async () => {
    if (!confirmAction) return;
    setActing(true);
    try {
      const { client, mode } = confirmAction;
      await api.delete(`/clients/${client._id}`, { params: { mode } });
      toast.success(
        mode === 'delete'
          ? `Deleted "${client.clientName}".`
          : client.status === 'archived'
          ? `Restored "${client.clientName}".`
          : `Archived "${client.clientName}".`
      );
      setConfirmAction(null);
      fetchClients();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
      setConfirmAction(null);
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative min-w-[240px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client name, username, site..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3CB371]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
          >
            <option value="active">Active Clients</option>
            <option value="archived">Archived Clients</option>
            <option value="all">All Clients</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingClient(null);
            setFormOpen(true);
          }}
          className="px-4 py-2 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Add Client
        </button>
      </div>

      {/* Clients Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading clients and totals..." />
        ) : clients.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No clients found"
            description="Create clients with preconfigured defaults to speed up record creation."
            action={
              <button
                type="button"
                onClick={() => {
                  setEditingClient(null);
                  setFormOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-[#3CB371] text-white text-xs font-semibold"
              >
                Add First Client
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3.5 text-left font-semibold">Client Name</th>
                  <th className="px-4 py-3.5 text-left font-semibold">Username</th>
                  <th className="px-4 py-3.5 text-left font-semibold">Partner</th>
                  <th className="px-4 py-3.5 text-left font-semibold">Defaults (Site / Type)</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Default Share</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Records</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Total Share</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Pay / Take</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Status</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {clients.map((c) => (
                  <tr key={c._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3.5 font-semibold text-slate-900 dark:text-white">
                      {c.clientName}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-slate-600 dark:text-slate-300">
                      {c.username}
                    </td>
                    <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                      {Array.isArray(c.attachedPartners) && c.attachedPartners.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {c.attachedPartners.map((ap) => (
                            <span
                              key={ap.partnerId}
                              className="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-[#F0FFF0] dark:bg-[#173526] text-[#2E8B57] dark:text-[#8FBC8F] border border-[#8FBC8F]/40"
                            >
                              {ap.partnerName} ({ap.sharePercentage}%)
                            </span>
                          ))}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-slate-500 dark:text-slate-400">
                      {[c.defaultSite, c.defaultType, c.defaultAccountType].filter(Boolean).join(' • ') || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums">
                      {c.defaultSharePercentage}%
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {formatNumber(c.stats?.totalRecords || 0, settings)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatCurrency(c.stats?.remainingShareAmount ?? c.stats?.totalOurShareAmount ?? 0, settings)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold tabular-nums">
                      {c.stats?.netDirection === 'PAY_TO_CLIENT' ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">
                          Pay {formatCurrency(c.stats.netAmount, settings)}
                        </span>
                      ) : c.stats?.netDirection === 'TAKE_FROM_CLIENT' ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                          Take {formatCurrency(c.stats.netAmount, settings)}
                        </span>
                      ) : (
                        <span className="text-slate-400">Settled</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <StatusBadge value={c.status} />
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewClientId(c._id)}
                          title="View Client Records & Totals"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingClient(c);
                            setFormOpen(true);
                          }}
                          title="Edit Client"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ client: c, mode: 'archive' })}
                          title={c.status === 'archived' ? 'Restore Client' : 'Archive Client'}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {c.status === 'archived' ? (
                            <RotateCcw className="w-4 h-4" />
                          ) : (
                            <Archive className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ client: c, mode: 'delete' })}
                          title="Delete Client"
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

      <ClientFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        initialClient={editingClient}
        onSaved={fetchClients}
      />

      <ClientDetailDrawer
        clientId={viewClientId}
        onClose={() => setViewClientId(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleConfirm}
        loading={acting}
        variant={confirmAction?.mode === 'delete' ? 'danger' : 'warning'}
        title={
          confirmAction?.mode === 'delete'
            ? 'Delete Client'
            : confirmAction?.client?.status === 'archived'
            ? 'Restore Client'
            : 'Archive Client'
        }
        message={
          confirmAction?.mode === 'delete'
            ? `Delete "${confirmAction?.client?.clientName}"? Clients with active records cannot be deleted (archive them instead).`
            : confirmAction?.client?.status === 'archived'
            ? `Restore "${confirmAction?.client?.clientName}" back to active status?`
            : `Archive "${confirmAction?.client?.clientName}"? All historical records will remain intact.`
        }
        confirmText={
          confirmAction?.mode === 'delete'
            ? 'Delete Client'
            : confirmAction?.client?.status === 'archived'
            ? 'Restore'
            : 'Archive'
        }
      />
    </div>
  );
}

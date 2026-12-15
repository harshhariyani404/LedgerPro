import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Search,
  Edit3,
  Archive,
  RotateCcw,
  Trash2,
  Eye,
  Handshake,
  Download,
} from 'lucide-react';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency } from '../utils/formatters';
import StatusBadge from '../components/common/StatusBadge';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';
import ConfirmDialog from '../components/common/ConfirmDialog';
import PartnerFormModal from '../components/partners/PartnerFormModal';
import PartnerDetailDrawer from '../components/partners/PartnerDetailDrawer';
import PeriodFilterBar from '../components/common/PeriodFilterBar';

export default function PartnersPage() {
  const { settings } = useSettings();
  const toast = useToast();

  const [partners, setPartners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');
  const [periodFilter, setPeriodFilter] = useState({
    periodMode: 'all',
    startDate: '',
    endDate: '',
    site: '',
  });
  const [formOpen, setFormOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState(null);
  const [viewPartnerId, setViewPartnerId] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [acting, setActing] = useState(false);

  const fetchPartners = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/partners', {
        params: {
          search: search.trim(),
          status: statusFilter,
          ...(periodFilter.startDate ? { startDate: periodFilter.startDate } : {}),
          ...(periodFilter.endDate ? { endDate: periodFilter.endDate } : {}),
          ...(periodFilter.site ? { site: periodFilter.site } : {}),
          limit: 100,
        },
      });
      setPartners(res.data?.data?.items || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load partners.'));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, periodFilter, toast]);

  useEffect(() => {
    const timer = setTimeout(fetchPartners, 200);
    return () => clearTimeout(timer);
  }, [fetchPartners]);

  const handleConfirm = async () => {
    if (!confirmAction) return;
    setActing(true);
    try {
      const { partner, mode } = confirmAction;
      await api.delete(`/partners/${partner._id}`, { params: { mode } });
      toast.success(
        mode === 'delete'
          ? `Deleted partner "${partner.partnerName}".`
          : partner.status === 'archived'
          ? `Restored partner "${partner.partnerName}".`
          : `Archived partner "${partner.partnerName}".`
      );
      setConfirmAction(null);
      fetchPartners();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
      setConfirmAction(null);
    } finally {
      setActing(false);
    }
  };

  const handleExportAllPartners = async () => {
    try {
      await downloadAuthenticatedFile(
        '/partners/export',
        {
          search: search.trim(),
          status: statusFilter,
          ...(periodFilter.startDate ? { startDate: periodFilter.startDate } : {}),
          ...(periodFilter.endDate ? { endDate: periodFilter.endDate } : {}),
          ...(periodFilter.site ? { site: periodFilter.site } : {}),
        },
        'partners-ledger-report.xlsx'
      );
      toast.success('Partners ledger report exported.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export partners report.'));
    }
  };

  const handleExportPartnerLedger = async (partner) => {
    try {
      await downloadAuthenticatedFile(
        `/partners/${partner._id}/export`,
        {
          ...(periodFilter.startDate ? { startDate: periodFilter.startDate } : {}),
          ...(periodFilter.endDate ? { endDate: periodFilter.endDate } : {}),
          ...(periodFilter.site ? { site: periodFilter.site } : {}),
        },
        `${partner.partnerName || partner.username || 'partner'}-ledger.xlsx`
      );
      toast.success(`Exported ledger for "${partner.partnerName}".`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export partner ledger.'));
    }
  };

  const totalGetsFromClients = partners.reduce(
    (sum, p) => sum + Number(p.stats?.toTakeFromClient || 0),
    0
  );
  const totalPaysToClients = partners.reduce(
    (sum, p) => sum + Number(p.stats?.toPayClient || 0),
    0
  );

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
          <div className="text-xs font-medium text-slate-500">Active Partners</div>
          <div className="text-2xl font-bold mt-1.5 tabular-nums">{partners.length}</div>
        </div>
        <div className="bg-[#2E8B57] text-white rounded-2xl p-5 shadow-sm">
          <div className="text-xs font-medium text-[#F0FFF0]/85">Partners Lena (Clients)</div>
          <div className="text-2xl font-bold mt-1.5 tabular-nums">
            {formatCurrency(totalGetsFromClients, settings)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-5">
          <div className="text-xs font-medium text-slate-500">Partners Dena (Clients)</div>
          <div className="text-2xl font-bold text-amber-600 mt-1.5 tabular-nums">
            {formatCurrency(totalPaysToClients, settings)}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#2E8B57]/70 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search partner name, code, phone..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]"
            >
              <option value="active">Active Partners</option>
              <option value="archived">Archived Partners</option>
              <option value="all">All Partners</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportAllPartners}
              className="px-3.5 py-2 rounded-xl border border-[#8FBC8F] bg-[#F0FFF0] hover:bg-[#E2F8E2] text-[#2E8B57] dark:bg-[#173526] dark:text-[#8FBC8F] text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Export Excel
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingPartner(null);
                setFormOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Add Partner
            </button>
          </div>
        </div>
        <div className="pt-2 border-t border-[#8FBC8F]/25">
          <PeriodFilterBar
            periodMode={periodFilter.periodMode}
            startDate={periodFilter.startDate}
            endDate={periodFilter.endDate}
            site={periodFilter.site}
            showSite
            onChange={(next) => setPeriodFilter(next)}
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading partners & individual payouts..." />
        ) : partners.length === 0 ? (
          <EmptyState
            icon={Handshake}
            title="No partners found"
            description="Create partners and attach them to clients to track individual payouts."
            action={
              <button
                type="button"
                onClick={() => {
                  setEditingPartner(null);
                  setFormOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-[#3CB371] text-white text-xs font-semibold"
              >
                Add First Partner
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase border-b border-[#8FBC8F]/35">
                <tr>
                  <th className="px-4 py-3.5 text-left font-semibold">Partner</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Clients / Records</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Lena (Clients)</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Dena (Clients)</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Client Net</th>
                  <th className="px-4 py-3.5 text-center font-semibold">With Other Partners</th>
                  <th className="px-4 py-3.5 text-center font-semibold">Status</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                {partners.map((p) => (
                  <tr key={p._id} className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900 dark:text-white">{p.partnerName}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {p.username}{p.phone ? ` • ${p.phone}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {p.stats?.totalClients || 0} / {p.stats?.totalRecords || 0}
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold tabular-nums text-[#2E8B57] dark:text-[#8FBC8F]">
                      {formatCurrency(p.stats?.toTakeFromClient || 0, settings)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold tabular-nums text-amber-600">
                      {formatCurrency(p.stats?.toPayClient || 0, settings)}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      {p.stats?.netDirection === 'TAKE_FROM_CLIENT' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                          Lena {formatCurrency(p.stats.netAmount, settings)}
                        </span>
                      ) : p.stats?.netDirection === 'PAY_TO_CLIENT' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          Dena {formatCurrency(p.stats.netAmount, settings)}
                        </span>
                      ) : (
                        <span className="text-slate-400">Settled</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      {Array.isArray(p.stats?.interPartnerBalances) &&
                      p.stats.interPartnerBalances.length > 0 ? (
                        <div className="flex flex-wrap justify-center gap-1">
                          {p.stats.interPartnerBalances.map((ip) =>
                            ip.netDirection === 'PAY_TO_PARTNER' ? (
                                <span
                                key={ip.partnerId}
                                className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200"
                              >
                                Dena {ip.partnerName} {formatCurrency(ip.netAmount, settings)}
                              </span>
                            ) : (
                              <span
                                key={ip.partnerId}
                                className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]"
                              >
                                Lena {formatCurrency(ip.netAmount, settings)} from {ip.partnerName}
                              </span>
                            )
                          )}
                        </div>
                      ) : p.stats?.interPartnerNetDirection === 'PAY_TO_PARTNER' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          Dena {formatCurrency(p.stats.interPartnerNetAmount, settings)}
                        </span>
                      ) : p.stats?.interPartnerNetDirection === 'RECEIVE_FROM_PARTNER' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                          Lena {formatCurrency(p.stats.interPartnerNetAmount, settings)}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <StatusBadge value={p.status} />
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewPartnerId(p._id)}
                          title="View Client-Wise Breakdown"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#2E8B57] hover:bg-[#F0FFF0]"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportPartnerLedger(p)}
                          title="Export Partner Ledger (Excel)"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#2E8B57] hover:bg-[#F0FFF0]"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPartner(p);
                            setFormOpen(true);
                          }}
                          title="Edit Partner"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#3CB371] hover:bg-[#F0FFF0]"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ partner: p, mode: 'archive' })}
                          title={p.status === 'archived' ? 'Restore Partner' : 'Archive Partner'}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50"
                        >
                          {p.status === 'archived' ? (
                            <RotateCcw className="w-4 h-4" />
                          ) : (
                            <Archive className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ partner: p, mode: 'delete' })}
                          title="Delete Partner"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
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

      <PartnerFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        initialPartner={editingPartner}
        onSaved={fetchPartners}
      />

      <PartnerDetailDrawer
        partnerId={viewPartnerId}
        onClose={() => setViewPartnerId(null)}
        onSettled={fetchPartners}
      />

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleConfirm}
        loading={acting}
        variant={confirmAction?.mode === 'delete' ? 'danger' : 'warning'}
        title={confirmAction?.mode === 'delete' ? 'Delete Partner' : 'Archive / Restore Partner'}
        message={
          confirmAction?.mode === 'delete'
            ? `Delete partner "${confirmAction?.partner?.partnerName}"? Partners linked to clients or records cannot be deleted (archive instead).`
            : `Toggle archive status for "${confirmAction?.partner?.partnerName}"?`
        }
        confirmText="Confirm"
      />
    </div>
  );
}

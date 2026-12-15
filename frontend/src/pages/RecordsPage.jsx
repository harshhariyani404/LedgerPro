import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  Download,
  Printer,
  Upload,
  Columns3,
  SlidersHorizontal,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Landmark,
  Table2,
  ChevronDown,
} from 'lucide-react';
import { api, downloadAuthenticatedFile, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency, formatDate, formatNumber } from '../utils/formatters';
import StatusBadge from '../components/common/StatusBadge';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';
import ConfirmDialog from '../components/common/ConfirmDialog';
import RecordFormModal from '../components/records/RecordFormModal';
import ImportRecordsModal from '../components/records/ImportRecordsModal';
import SettlementActionModal from '../components/settlements/SettlementActionModal';
import PayoutSummaryDisplay from '../components/settlements/PayoutSummaryDisplay';
import PeriodFilterBar from '../components/common/PeriodFilterBar';

const ALL_COLUMNS = [
  { key: 'username', label: 'User Name', defaultOn: true },
  { key: 'site', label: 'Site', defaultOn: true },
  { key: 'totalCredit', label: 'CR (Given)', defaultOn: true },
  { key: 'availablePoints', label: 'Current Pts', defaultOn: true },
  { key: 'finalPoints', label: 'Client (P/L)', defaultOn: true },
  { key: 'ourShareAmount', label: 'Our Share', defaultOn: false },
  { key: 'partnerShareAmount', label: 'Partners (Lena / Dena)', defaultOn: true },
  { key: 'payTake', label: 'Lena / Dena', defaultOn: true },
  { key: 'remark', label: 'Status', defaultOn: true },
  { key: 'accountType', label: 'Account Type', defaultOn: false },
  { key: 'startDate', label: 'Last Date', defaultOn: false },
  { key: 'type', label: 'Type', defaultOn: false },
  { key: 'deposit', label: 'Deposit', defaultOn: false },
  { key: 'withdraw', label: 'Withdraw', defaultOn: false },
  { key: 'ourSharePercentage', label: 'Share %', defaultOn: false },
  { key: 'paymentMethod', label: 'Method', defaultOn: false },
];

export default function RecordsPage({ initialSearch = '' }) {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();

  const typeOptions = getMasterOptions('TYPE', { activeOnly: false });
  const accountTypeOptions = getMasterOptions('ACCOUNT_TYPE', { activeOnly: false });
  const siteOptions = getMasterOptions('SITE', { activeOnly: false });
  const remarkOptions = getMasterOptions('REMARK', { activeOnly: false });

  const [clientOptions, setClientOptions] = useState([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [colMenuOpen, setColMenuOpen] = useState(false);

  const [periodMode, setPeriodMode] = useState('all');
  const [filters, setFilters] = useState({
    search: initialSearch || '',
    startDate: '',
    endDate: '',
    clientId: '',
    type: '',
    accountType: '',
    site: '',
    remark: '',
  });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(settings?.tablePreferences?.defaultPageSize || 25);
  const [sortBy, setSortBy] = useState('startDate');
  const [sortOrder, setSortOrder] = useState('desc');
  const [visibleColumns, setVisibleColumns] = useState(() => {
    const saved = localStorage.getItem('ledgerpro_visible_cols_v4');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        // fallback
      }
    }
    return ALL_COLUMNS.filter((c) => c.defaultOn).map((c) => c.key);
  });

  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({});
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [settlementTarget, setSettlementTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (initialSearch !== undefined && initialSearch !== filters.search) {
      setFilters((f) => ({ ...f, search: initialSearch }));
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSearch]);

  useEffect(() => {
    api
      .get('/clients/options', { params: { includeInactive: 'true' } })
      .then((res) => setClientOptions(res.data?.data || []))
      .catch(() => {});
  }, []);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit, sortBy, sortOrder };
      Object.entries(filters).forEach(([k, v]) => {
        if (v) params[k] = v;
      });
      const res = await api.get('/records', { params });
      const data = res.data?.data;
      setRecords(data?.items || []);
      setSummary(data?.summary || {});
      setPagination(data?.pagination || { page: 1, limit, total: 0, totalPages: 1 });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to fetch records.'));
    } finally {
      setLoading(false);
    }
  }, [page, limit, sortBy, sortOrder, filters, toast]);

  useEffect(() => {
    const timer = setTimeout(fetchRecords, 180);
    return () => clearTimeout(timer);
  }, [fetchRecords]);

  const handleSort = (columnKey) => {
    if (sortBy === columnKey) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(columnKey);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const toggleColumn = (key) => {
    setVisibleColumns((prev) => {
      const next = prev.includes(key)
        ? prev.length > 1
          ? prev.filter((k) => k !== key)
          : prev
        : [...prev, key];
      localStorage.setItem('ledgerpro_visible_cols_v4', JSON.stringify(next));
      return next;
    });
  };

  const resetFilters = () => {
    setPeriodMode('all');
    setFilters({
      search: '',
      startDate: '',
      endDate: '',
      clientId: '',
      type: '',
      accountType: '',
      site: '',
      remark: '',
    });
    setPage(1);
  };

  const activeAdvancedFilterCount = [
    filters.clientId,
    filters.type,
    filters.accountType,
    filters.site,
    filters.remark,
  ].filter(Boolean).length;

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/records/${deleteTarget._id}`);
      toast.success(`Deleted record for "${deleteTarget.username}"`);
      setDeleteTarget(null);
      fetchRecords();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete record.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = async (format) => {
    setExportMenuOpen(false);
    try {
      const params = { format };
      Object.entries(filters).forEach(([k, v]) => {
        if (v) params[k] = v;
      });
      await downloadAuthenticatedFile('/records/export', params, `records-export.${format}`);
      toast.success(`Exported records as ${format.toUpperCase()}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Export failed.'));
    }
  };

  const handlePrint = async () => {
    setExportMenuOpen(false);
    if (window.electronAPI?.printWindow) {
      await window.electronAPI.printWindow();
    } else {
      window.print();
    }
  };

  const isColVisible = (key) => visibleColumns.includes(key);
  const shareLabel = settings?.defaultShareLabel || 'Our Share';

  return (
    <div className="space-y-4">
      {/* Streamlined Action Bar */}
      <div className="no-print bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#2E8B57]/70 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filters.search}
                onChange={(e) => {
                  setFilters((f) => ({ ...f, search: e.target.value }));
                  setPage(1);
                }}
                placeholder="Search username or site..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 dark:border-[#244634] bg-[#F0FFF0]/50 dark:bg-[#091510] focus:outline-none focus:ring-2 focus:ring-[#3CB371] focus:bg-white"
              />
            </div>

            <PeriodFilterBar
              periodMode={periodMode}
              startDate={filters.startDate}
              endDate={filters.endDate}
              site={filters.site}
              showSite
              onChange={({ periodMode: nextMode, startDate, endDate, site }) => {
                setPeriodMode(nextMode);
                setFilters((f) => ({ ...f, startDate, endDate, site }));
                setPage(1);
              }}
            />

            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                filtersOpen || activeAdvancedFilterCount > 0
                  ? 'border-[#3CB371] bg-[#F0FFF0] text-[#2E8B57]'
                  : 'border-[#8FBC8F]/45 text-slate-600 dark:text-slate-300 hover:bg-[#F0FFF0]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filters
              {activeAdvancedFilterCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#3CB371] text-white text-[10px]">
                  {activeAdvancedFilterCount}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Columns Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setColMenuOpen((o) => !o)}
                className="px-3 py-1.5 rounded-xl border border-[#8FBC8F]/45 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-[#F0FFF0] flex items-center gap-1.5"
              >
                <Columns3 className="w-3.5 h-3.5" />
                Columns
              </button>
              {colMenuOpen && (
                <div className="absolute right-0 mt-2 w-52 bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40 rounded-2xl shadow-xl p-2 z-30 max-h-80 overflow-y-auto space-y-0.5">
                  {ALL_COLUMNS.map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#F0FFF0] dark:hover:bg-[#173526] text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={isColVisible(col.key)}
                        onChange={() => toggleColumn(col.key)}
                        className="rounded border-[#8FBC8F] text-[#3CB371] focus:ring-[#3CB371]"
                      />
                      <span>{col.key === 'ourShareAmount' ? shareLabel : col.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
              title="Export Excel Sheet"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>

            {/* Export / Import Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((o) => !o)}
                className="px-3 py-1.5 rounded-xl border border-[#8FBC8F]/45 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-[#F0FFF0] flex items-center gap-1.5"
              >
                More
                <ChevronDown className="w-3 h-3" />
              </button>
              {exportMenuOpen && (
                <div className="absolute right-0 mt-2 w-44 bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40 rounded-2xl shadow-xl p-1.5 z-30 text-xs">
                  <button
                    type="button"
                    onClick={() => handleExport('csv')}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#F0FFF0] dark:hover:bg-[#173526] flex items-center gap-2"
                  >
                    <Download className="w-3.5 h-3.5 text-[#2E8B57]" /> Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      setImportOpen(true);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#F0FFF0] dark:hover:bg-[#173526] flex items-center gap-2"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#3CB371]" /> Import File
                  </button>
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-[#F0FFF0] dark:hover:bg-[#173526] flex items-center gap-2"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-500" /> Print View
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setEditingRecord(null);
                setFormOpen(true);
              }}
              className="px-4 py-1.5 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Create Account
            </button>
          </div>
        </div>

        {/* Collapsible Secondary Filters */}
        {filtersOpen && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 pt-3 border-t border-[#8FBC8F]/25">
            <select
              value={filters.clientId}
              onChange={(e) => {
                setFilters((f) => ({ ...f, clientId: e.target.value }));
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/40 dark:bg-[#091510]"
            >
              <option value="">All Clients</option>
              {clientOptions.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.clientName}{c.status === 'inactive' ? ' (Inactive)' : ''}
                </option>
              ))}
            </select>
            <select
              value={filters.type}
              onChange={(e) => {
                setFilters((f) => ({ ...f, type: e.target.value }));
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/40 dark:bg-[#091510]"
            >
              <option value="">All Types</option>
              {typeOptions.map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
            <select
              value={filters.accountType}
              onChange={(e) => {
                setFilters((f) => ({ ...f, accountType: e.target.value }));
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/40 dark:bg-[#091510]"
            >
              <option value="">All Account Types</option>
              {accountTypeOptions.map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
            <select
              value={filters.site}
              onChange={(e) => {
                setFilters((f) => ({ ...f, site: e.target.value }));
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/40 dark:bg-[#091510]"
            >
              <option value="">All Sites</option>
              {siteOptions.map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
            <select
              value={filters.remark}
              onChange={(e) => {
                setFilters((f) => ({ ...f, remark: e.target.value }));
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/40 dark:bg-[#091510]"
            >
              <option value="">All Remarks</option>
              {remarkOptions.map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={resetFilters}
              className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-[#8FBC8F]/45 text-slate-600 hover:bg-[#F0FFF0] flex items-center justify-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Clear All
            </button>
          </div>
        )}
      </div>

      {/* Compact 4-Metric Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 px-4 py-3">
          <div className="text-[11px] text-slate-400">Total Credit Given (CR)</div>
          <div className="text-base font-bold tabular-nums mt-0.5 text-amber-600 dark:text-amber-400">
            {formatNumber(summary.totalCredit || 0, settings)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 px-4 py-3">
          <div className="text-[11px] text-slate-400">Current Points (pts)</div>
          <div className="text-base font-bold tabular-nums mt-0.5">
            {formatNumber(summary.totalAvailablePoints || 0, settings)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 px-4 py-3">
          <div className="text-[11px] text-slate-400">Users Dena</div>
          <div className="text-base font-bold tabular-nums mt-0.5 text-amber-600">
            {formatCurrency(summary.totalToPayClient || 0, settings)}
          </div>
        </div>
        <div className="bg-[#2E8B57] text-white rounded-2xl px-4 py-3 shadow-sm">
          <div className="text-[11px] text-[#F0FFF0]/85">Users Lena</div>
          <div className="text-base font-bold tabular-nums mt-0.5">
            {formatCurrency(summary.totalToTakeFromClient || 0, settings)}
          </div>
        </div>
      </div>

      {/* Main Data Table */}
      <div className="bg-white dark:bg-[#0F2419] rounded-2xl border border-[#8FBC8F]/35 dark:border-[#1E3A2B] overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading records..." />
        ) : records.length === 0 ? (
          <EmptyState
            icon={Table2}
            title="No records found"
            description="Add a new account record or adjust your search."
            action={
              <button
                type="button"
                onClick={() => {
                  setEditingRecord(null);
                  setFormOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-[#3CB371] text-white text-xs font-semibold"
              >
                + Add Record
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto max-h-[62vh]">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F0FFF0] dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F] uppercase tracking-wider border-b border-[#8FBC8F]/40">
                <tr>
                  {ALL_COLUMNS.filter((c) => isColVisible(c.key)).map((col) => {
                    const isNumeric = [
                      'totalCredit',
                      'availablePoints',
                      'deposit',
                      'withdraw',
                      'finalPoints',
                      'ourSharePercentage',
                      'ourShareAmount',
                      'partnerShareAmount',
                    ].includes(col.key);
                    const label = col.key === 'ourShareAmount' ? shareLabel : col.label;
                    return (
                      <th
                        key={col.key}
                        onClick={() => !['payTake', 'paymentMethod'].includes(col.key) && handleSort(col.key)}
                        className={`px-3.5 py-3.5 font-semibold cursor-pointer select-none whitespace-nowrap hover:bg-[#E4F7E4] dark:hover:bg-[#1B3B2B] transition-colors ${
                          isNumeric ? 'text-right' : ['remark', 'payTake'].includes(col.key) ? 'text-center' : 'text-left'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          {label}
                          {!['payTake', 'paymentMethod'].includes(col.key) && (
                            <ArrowUpDown
                              className={`w-3 h-3 ${sortBy === col.key ? 'text-[#3CB371]' : 'opacity-40'}`}
                            />
                          )}
                        </span>
                      </th>
                    );
                  })}
                  <th className="no-print px-3.5 py-3.5 text-right font-semibold whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FBC8F]/20 dark:divide-[#1E3A2B]">
                {records.map((r) => (
                  <tr
                    key={r._id}
                    className="hover:bg-[#F0FFF0]/60 dark:hover:bg-[#142D20]/60 transition-colors"
                  >
                    {isColVisible('startDate') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-slate-500">
                        {formatDate(r.startDate, settings?.dateFormat)}
                      </td>
                    )}
                    {isColVisible('username') && (
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-white">{r.username}</span>
                          {r.client?.status === 'inactive' && (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
                              Inactive
                            </span>
                          )}
                          {r.client?.status === 'archived' && (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
                              Archived
                            </span>
                          )}
                        </div>
                        {r.client?.clientName && r.client.clientName !== r.username && (
                          <div className="text-[10px] text-slate-400">{r.client.clientName}</div>
                        )}
                      </td>
                    )}
                    {isColVisible('type') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {r.type}
                      </td>
                    )}
                    {isColVisible('accountType') && (
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-lg bg-[#F0FFF0] dark:bg-[#173526] text-[#2E8B57] dark:text-[#8FBC8F] font-medium">
                          {r.accountType}
                        </span>
                      </td>
                    )}
                    {isColVisible('site') && (
                      <td className="px-3.5 py-3 whitespace-nowrap font-medium">{r.site}</td>
                    )}
                    {isColVisible('totalCredit') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-right tabular-nums">
                        <div>{formatNumber(r.totalCredit, settings)}</div>
                        {r.isDirectDeposit && (
                          <div className="text-[10px] font-semibold text-[#2E8B57]">
                            Direct Dep: {formatNumber(r.deposit || 0, settings)}
                          </div>
                        )}
                      </td>
                    )}
                    {isColVisible('availablePoints') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-right tabular-nums">
                        {formatNumber(r.availablePoints, settings)}
                      </td>
                    )}
                    {isColVisible('deposit') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-right tabular-nums text-[#2E8B57]">
                        {formatNumber(r.deposit || 0, settings)}
                      </td>
                    )}
                    {isColVisible('withdraw') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-right tabular-nums text-rose-600">
                        {formatNumber(r.withdraw || 0, settings)}
                      </td>
                    )}
                    {isColVisible('finalPoints') && (
                      <td
                        className={`px-3.5 py-3 whitespace-nowrap text-right tabular-nums font-bold ${
                          (r.remainingFinalPoints ?? r.finalPoints) < 0
                            ? 'text-rose-600'
                            : 'text-[#2E8B57] dark:text-[#8FBC8F]'
                        }`}
                      >
                        {formatNumber(r.remainingFinalPoints ?? r.finalPoints, settings)}
                      </td>
                    )}
                    {isColVisible('ourSharePercentage') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-right tabular-nums text-slate-500">
                        {r.ourSharePercentage}%
                      </td>
                    )}
                    {isColVisible('ourShareAmount') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-right tabular-nums font-bold">
                        <div>{formatCurrency(r.remainingShareAmount ?? r.ourShareAmount, settings)}</div>
                        {r.settledAmount > 0 && (
                          <div className="text-[10px] font-medium text-[#3CB371]">
                            Settled {formatCurrency(r.settledAmount, settings)}
                          </div>
                        )}
                      </td>
                    )}
                    {isColVisible('partnerShareAmount') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-right tabular-nums">
                        {Array.isArray(r.partnerSplits) && r.partnerSplits.length > 0 ? (
                          <div className="space-y-0.5">
                            {r.partnerSplits.map((sp, idx) => {
                              const dir = sp.payTake?.direction;
                              const amt = sp.payTake?.amount ?? Math.abs(sp.remainingShareAmount ?? 0);
                              return (
                                <div key={`${sp.partner || idx}`} className="text-[11px]">
                                  <span className="text-slate-500">
                                    {sp.partnerNameSnapshot || 'Partner'} ({sp.sharePercentage}%):
                                  </span>{' '}
                                  {dir === 'PAY_TO_CLIENT' ? (
                                    <span className="font-semibold text-amber-600">
                                      Dena {formatCurrency(amt, settings)}
                                    </span>
                                  ) : dir === 'TAKE_FROM_CLIENT' ? (
                                    <span className="font-semibold text-[#2E8B57] dark:text-[#8FBC8F]">
                                      Lena {formatCurrency(amt, settings)}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">0</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : r.partnerNameSnapshot || r.partner?.partnerName ? (
                          <div>
                            <div className="font-semibold text-[#2E8B57] dark:text-[#8FBC8F]">
                              {formatCurrency(r.partnerShareAmount || 0, settings)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {r.partner?.partnerName || r.partnerNameSnapshot}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    )}
                    {isColVisible('payTake') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-center">
                        <div className="flex flex-col items-center gap-0.5">
                          {r.payTake?.direction === 'PAY_TO_CLIENT' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                              Dena {formatCurrency(r.payTake.amount, settings)}
                            </span>
                          ) : r.payTake?.direction === 'TAKE_FROM_CLIENT' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F]">
                              Lena {formatCurrency(r.payTake.amount, settings)}
                            </span>
                          ) : r.payoutSummary?.direction ? (
                            <PayoutSummaryDisplay payoutSummary={r.payoutSummary} settings={settings} compact />
                          ) : (
                            <span className="text-slate-400 text-[11px]">Settled</span>
                          )}
                          {r.payTake?.direction !== 'SETTLED' && r.payoutSummary?.direction && (
                            <div className="text-[10px] text-slate-500">
                              {r.payoutSummary.direction === 'PAY_TO_CLIENT'
                                ? `User Lena ${formatCurrency(r.payoutSummary.userGetsAmount, settings)}`
                                : r.payoutSummary.partnersTotalGetsAmount > 0
                                ? `Partners Lena ${formatCurrency(r.payoutSummary.partnersTotalGetsAmount, settings)}`
                                : `Co. Lena ${formatCurrency(r.payoutSummary.companyGetsAmount, settings)}`}
                            </div>
                          )}
                        </div>
                      </td>
                    )}
                    {isColVisible('paymentMethod') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-slate-600">
                        {r.paymentMethod || '—'}
                      </td>
                    )}
                    {isColVisible('remark') && (
                      <td className="px-3.5 py-3 whitespace-nowrap text-center">
                        <StatusBadge value={r.remark} />
                      </td>
                    )}
                    <td className="no-print px-3.5 py-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSettlementTarget({ record: r, actionType: 'D' })}
                          title="Deposit / Settlement"
                          className="w-6 h-6 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center"
                        >
                          D
                        </button>
                        <button
                          type="button"
                          onClick={() => setSettlementTarget({ record: r, actionType: 'W' })}
                          title="Withdraw / Settlement"
                          className="w-6 h-6 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center justify-center"
                        >
                          W
                        </button>
                        <button
                          type="button"
                          onClick={() => setSettlementTarget({ record: r, actionType: null })}
                          title="Update Settlement"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#2E8B57] hover:bg-[#F0FFF0]"
                        >
                          <Landmark className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRecord(r);
                            setFormOpen(true);
                          }}
                          title="Edit User Record"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#3CB371] hover:bg-[#F0FFF0]"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(r)}
                          title="Delete"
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

        {/* Pagination */}
        <div className="no-print px-4 py-3 border-t border-[#8FBC8F]/30 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              <strong>{records.length}</strong> of <strong>{pagination.total}</strong> record(s)
            </span>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg border border-[#8FBC8F]/45 bg-[#F0FFF0]/40 dark:bg-[#091510]"
            >
              {[10, 25, 50, 100].map((sz) => (
                <option key={sz} value={sz}>
                  {sz} / page
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded-lg border border-[#8FBC8F]/45 disabled:opacity-40 flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <span>
              Page {pagination.page} / {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded-lg border border-[#8FBC8F]/45 disabled:opacity-40 flex items-center gap-1"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <RecordFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        initialRecord={editingRecord}
        onSaved={fetchRecords}
      />

      <ImportRecordsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={fetchRecords}
      />

      <SettlementActionModal
        open={Boolean(settlementTarget?.record)}
        onClose={() => setSettlementTarget(null)}
        record={settlementTarget?.record || null}
        actionType={settlementTarget?.actionType || null}
        onUpdated={fetchRecords}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Account Record"
        message={`Delete record for "${deleteTarget?.username}" (${deleteTarget?.site})?`}
        confirmText="Delete"
      />
    </div>
  );
}

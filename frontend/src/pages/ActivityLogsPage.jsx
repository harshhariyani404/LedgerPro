import React, { useState, useEffect, useCallback } from 'react';
import { History, Search, ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useSettings } from '../context/SettingsContext';
import { useToast } from '../context/ToastContext';
import { formatDateTime } from '../utils/formatters';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmptyState from '../components/common/EmptyState';
import Modal from '../components/common/Modal';

export default function ActivityLogsPage() {
  const { settings } = useSettings();
  const toast = useToast();

  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState({ search: '', entityType: '', startDate: '', endDate: '' });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [inspectLog, setInspectLog] = useState(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 25 };
      Object.entries(filters).forEach(([k, v]) => {
        if (v) params[k] = v;
      });
      const res = await api.get('/activity-logs', { params });
      setLogs(res.data?.data?.items || []);
      setPagination(res.data?.data?.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to load activity logs.'));
    } finally {
      setLoading(false);
    }
  }, [page, filters, toast]);

  useEffect(() => {
    const t = setTimeout(fetchLogs, 180);
    return () => clearTimeout(t);
  }, [fetchLogs]);

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => {
              setFilters((f) => ({ ...f, search: e.target.value }));
              setPage(1);
            }}
            placeholder="Search audit summary..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>
        <select
          value={filters.entityType}
          onChange={(e) => {
            setFilters((f) => ({ ...f, entityType: e.target.value }));
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
        >
          <option value="">All Entities</option>
          <option value="Record">Records</option>
          <option value="Client">Clients</option>
          <option value="Settlement">Settlements</option>
          <option value="MasterData">Master Data</option>
          <option value="ApplicationSettings">Settings</option>
          <option value="Backup">Backup</option>
          <option value="Report">Reports</option>
          <option value="Admin">Auth</option>
        </select>
        <input
          type="date"
          value={filters.startDate}
          onChange={(e) => {
            setFilters((f) => ({ ...f, startDate: e.target.value }));
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
        />
        <input
          type="date"
          value={filters.endDate}
          onChange={(e) => {
            setFilters((f) => ({ ...f, endDate: e.target.value }));
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
        />
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading activity audit trail..." />
        ) : logs.length === 0 ? (
          <EmptyState icon={History} title="No activity logs found" description="Every create, update, delete, settlement, and export action is recorded here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Timestamp</th>
                  <th className="px-4 py-3 text-left">Action</th>
                  <th className="px-4 py-3 text-left">Entity</th>
                  <th className="px-4 py-3 text-left">Summary</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((log) => (
                  <tr key={log._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                      {formatDateTime(log.createdAt, settings?.dateFormat)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] font-semibold">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {log.entityType}
                    </td>
                    <td className="px-4 py-3 text-slate-800 dark:text-slate-200">{log.summary}</td>
                    <td className="px-4 py-3 text-right">
                      {(log.previousValues || log.newValues || log.metadata) && (
                        <button
                          type="button"
                          onClick={() => setInspectLog(log)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Inspect Previous / New Values"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>Total events: {pagination.total}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <span>
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 flex items-center gap-1"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <Modal
        open={Boolean(inspectLog)}
        onClose={() => setInspectLog(null)}
        title={`Audit Snapshot: ${inspectLog?.action}`}
        subtitle={inspectLog?.summary}
        maxWidth="max-w-3xl"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {inspectLog?.previousValues && (
            <div>
              <div className="font-bold text-slate-500 uppercase mb-1.5">Previous Values</div>
              <pre className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-x-auto max-h-72 text-[11px]">
                {JSON.stringify(inspectLog.previousValues, null, 2)}
              </pre>
            </div>
          )}
          {inspectLog?.newValues && (
            <div>
              <div className="font-bold text-slate-500 uppercase mb-1.5">New Values</div>
              <pre className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-x-auto max-h-72 text-[11px]">
                {JSON.stringify(inspectLog.newValues, null, 2)}
              </pre>
            </div>
          )}
          {inspectLog?.metadata && !inspectLog?.previousValues && !inspectLog?.newValues && (
            <div className="md:col-span-2">
              <div className="font-bold text-slate-500 uppercase mb-1.5">Metadata</div>
              <pre className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-x-auto max-h-72 text-[11px]">
                {JSON.stringify(inspectLog.metadata, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

import React, { useState } from 'react';
import { Upload, CheckCircle2, AlertCircle } from 'lucide-react';
import Modal from '../common/Modal';
import { api, getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useSettings } from '../../context/SettingsContext';
import { formatDate, formatNumber, formatCurrency } from '../../utils/formatters';

export default function ImportRecordsModal({ open, onClose, onImported }) {
  const { settings } = useSettings();
  const toast = useToast();

  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);

  const handlePreview = async () => {
    if (!file) return;
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.post('/backups/import/preview', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setPreview(res.data?.data || null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to parse spreadsheet.'));
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = async () => {
    if (!preview?.validRows?.length) return;
    setCommitting(true);
    try {
      const res = await api.post('/backups/import/commit', {
        rows: preview.validRows,
        skipDuplicates,
      });
      const { importedCount, skippedDuplicates } = res.data.data;
      toast.success(`Imported ${importedCount} record(s). Skipped ${skippedDuplicates} duplicate(s).`);
      setFile(null);
      setPreview(null);
      onImported?.();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to import records.'));
    } finally {
      setCommitting(false);
    }
  };

  const resetAndClose = () => {
    setFile(null);
    setPreview(null);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={resetAndClose}
      title="Import Records from Excel / CSV"
      subtitle="Validate rows, inspect duplicate warnings, and calculate values before importing."
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Select `.xlsx` or `.csv` file
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Expected columns: Start Date, Username, Type, Account Type, Site, Total Credit, Available Points, Our Share (%), Remark
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setPreview(null);
              }}
              className="text-xs text-slate-600 dark:text-slate-300"
            />
            <button
              type="button"
              disabled={!file || loading}
              onClick={handlePreview}
              className="px-4 py-2 rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              {loading ? 'Validating...' : 'Validate File'}
            </button>
          </div>
        </div>

        {preview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800">
                <div className="text-[11px] text-slate-500">Total Rows</div>
                <div className="text-lg font-bold">{preview.totalRows}</div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                <div className="text-[11px]">Valid Rows</div>
                <div className="text-lg font-bold">{preview.validCount}</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
                <div className="text-[11px]">Potential Duplicates</div>
                <div className="text-lg font-bold">{preview.duplicateCount}</div>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300">
                <div className="text-[11px]">Invalid Rows</div>
                <div className="text-lg font-bold">{preview.invalidCount}</div>
              </div>
            </div>

            {preview.invalidRows.length > 0 && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 max-h-36 overflow-y-auto text-xs space-y-1">
                <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" /> Invalid Rows (will be skipped):
                </div>
                {preview.invalidRows.map((inv) => (
                  <div key={inv.rowNumber} className="text-rose-600 dark:text-rose-300">
                    Row #{inv.rowNumber}: {inv.errors.join(', ')}
                  </div>
                ))}
              </div>
            )}

            {preview.validRows.length > 0 && (
              <>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Skip rows that match existing records (recommended to prevent duplicates)
                </label>

                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto max-h-64">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left">Row</th>
                        <th className="px-3 py-2 text-left">Date</th>
                        <th className="px-3 py-2 text-left">Username</th>
                        <th className="px-3 py-2 text-left">Site</th>
                        <th className="px-3 py-2 text-right">Credit</th>
                        <th className="px-3 py-2 text-right">Avail</th>
                        <th className="px-3 py-2 text-right">Final</th>
                        <th className="px-3 py-2 text-right">Share</th>
                        <th className="px-3 py-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {preview.validRows.slice(0, 100).map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="px-3 py-2">#{r.rowNumber}</td>
                          <td className="px-3 py-2">{formatDate(r.startDate, settings?.dateFormat)}</td>
                          <td className="px-3 py-2 font-semibold">{r.username}</td>
                          <td className="px-3 py-2">{r.site}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatNumber(r.totalCredit, settings)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatNumber(r.availablePoints, settings)}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatNumber(r.finalPoints, settings)}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatCurrency(r.ourShareAmount, settings)}</td>
                          <td className="px-3 py-2 text-center">
                            {r.isDuplicate ? (
                              <span className="text-amber-600 font-semibold">Duplicate</span>
                            ) : (
                              <span className="text-emerald-600 font-semibold">Ready</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetAndClose}
                    className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={committing}
                    onClick={handleCommit}
                    className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {committing ? 'Importing...' : 'Commit Valid Rows'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

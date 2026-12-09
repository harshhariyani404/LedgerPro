import React, { useState, useEffect, useRef } from 'react';
import { Calculator, AlertTriangle, Trash2, Lock, Unlock, PlusCircle } from 'lucide-react';
import Modal from '../common/Modal';
import PartnerSearchPicker from '../partners/PartnerSearchPicker';
import { api, getApiErrorMessage } from '../../services/api';
import { useSettings } from '../../context/SettingsContext';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatNumber,
  toInputDateValue,
  computeEqualSplits,
  isEqualSplitGroup,
  getRemainingSharePercentage,
  sanitizeNumberInput,
} from '../../utils/formatters';

export default function RecordFormModal({ open, onClose, initialRecord, onSaved }) {
  const { settings, getMasterOptions } = useSettings();
  const toast = useToast();

  const typeOptions = getMasterOptions('TYPE');
  const accountTypeOptions = getMasterOptions('ACCOUNT_TYPE');
  const siteOptions = getMasterOptions('SITE');
  const remarkOptions = getMasterOptions('REMARK');

  const [clients, setClients] = useState([]);
  const [partnersList, setPartnersList] = useState([]);
  const [autoSplit, setAutoSplit] = useState(true);
  const [form, setForm] = useState({
    startDate: toInputDateValue(new Date()),
    clientId: '',
    username: '',
    type: '',
    accountType: '',
    site: '',
    totalCredit: '0',
    addCreditPoints: '',
    availablePoints: '',
    deposit: 0,
    withdraw: 0,
    ourSharePercentage: settings.defaultSharePercentage ?? 100,
    partnerSplits: [],
    handledByPartnerId: '',
    paymentFormat: '',
    paymentMethod: '',
    settledAmount: '',
    remark: '',
    notes: '',
  });

  const [calculated, setCalculated] = useState({
    finalPoints: 0,
    ourShareAmount: 0,
    partnerShareAmount: 0,
    netShareAmount: 0,
    uplinePercentage: 0,
    uplineAmount: 0,
    partnerSplits: [],
  });
  const [calculating, setCalculating] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState(null);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [baseLocked, setBaseLocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const addPointsInputRef = useRef(null);
  const latestCreditAvailRef = useRef({ totalCredit: '', availablePoints: '' });
  latestCreditAvailRef.current = {
    totalCredit: form.totalCredit,
    availablePoints: form.availablePoints,
  };

  useEffect(() => {
    if (!open) return;
    Promise.all([api.get('/clients/options'), api.get('/partners/options')])
      .then(([cRes, pRes]) => {
        setClients(cRes.data?.data || []);
        setPartnersList(pRes.data?.data || []);
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setDuplicateWarning(null);
    setAllowDuplicate(false);
    setBaseLocked(false);

    if (initialRecord) {
      const initialSplits =
        Array.isArray(initialRecord.partnerSplits) && initialRecord.partnerSplits.length > 0
          ? initialRecord.partnerSplits.map((sp) => ({
              partnerId: sp.partner?._id || sp.partner || '',
              partnerName: sp.partnerNameSnapshot || '',
              sharePercentage: sp.sharePercentage ?? 0,
            }))
          : initialRecord.partner
          ? [
              {
                partnerId: initialRecord.partner?._id || initialRecord.partner,
                partnerName: initialRecord.partnerNameSnapshot || initialRecord.partner?.partnerName || '',
                sharePercentage: initialRecord.partnerSharePercentage ?? 0,
              },
            ]
          : [];

      setAutoSplit(isEqualSplitGroup(initialSplits, 100));
      setForm({
        startDate: toInputDateValue(initialRecord.startDate),
        clientId: initialRecord.client?._id || initialRecord.client || '',
        username: initialRecord.username || '',
        type: initialRecord.type || '',
        accountType: initialRecord.accountType || '',
        site: initialRecord.site || '',
        totalCredit: initialRecord.totalCredit ?? '',
        addCreditPoints: '',
        availablePoints: initialRecord.availablePoints ?? '',
        deposit: initialRecord.deposit ?? 0,
        withdraw: initialRecord.withdraw ?? 0,
        ourSharePercentage: initialRecord.ourSharePercentage ?? settings.defaultSharePercentage ?? 100,
        partnerSplits: initialSplits,
        handledByPartnerId: initialRecord.handledByPartner?._id || initialRecord.handledByPartner || '',
        paymentFormat: initialRecord.paymentFormat || '',
        paymentMethod: initialRecord.paymentMethod || '',
        settledAmount: initialRecord.settledAmount ?? '',
        remark: initialRecord.remark || '',
        notes: initialRecord.notes || '',
      });
      setCalculated({
        finalPoints: initialRecord.finalPoints ?? 0,
        ourShareAmount: initialRecord.ourShareAmount ?? 0,
        partnerShareAmount: initialRecord.partnerShareAmount ?? 0,
        netShareAmount: initialRecord.netShareAmount ?? initialRecord.ourShareAmount ?? 0,
        uplinePercentage: initialRecord.uplinePercentage ?? 0,
        uplineAmount: initialRecord.uplineAmount ?? 0,
        partnerSplits: initialRecord.partnerSplits || [],
      });
    } else {
      setAutoSplit(true);
      setForm({
        startDate: toInputDateValue(new Date()),
        clientId: '',
        username: '',
        type: typeOptions[0]?.label || '',
        accountType: accountTypeOptions[0]?.label || '',
        site: siteOptions[0]?.label || '',
        totalCredit: '0',
        addCreditPoints: '',
        availablePoints: '',
        deposit: 0,
        withdraw: 0,
        ourSharePercentage: settings.defaultSharePercentage ?? 100,
        partnerSplits: [],
        handledByPartnerId: '',
        paymentFormat: '',
        paymentMethod: '',
        settledAmount: '',
        remark: remarkOptions.find((r) => r.code === 'PENDING')?.label || remarkOptions[0]?.label || 'PENDING',
        notes: '',
      });
      setCalculated({
        finalPoints: 0,
        ourShareAmount: 0,
        partnerShareAmount: 0,
        netShareAmount: 0,
        uplinePercentage: 0,
        uplineAmount: 0,
        partnerSplits: [],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRecord]);

  const effectiveTotalCredit =
    form.totalCredit === ''
      ? ''
      : Number(form.totalCredit || 0) + Math.max(0, Number(form.addCreditPoints || 0));

  useEffect(() => {
    if (!open) return;
    const credit = Number(effectiveTotalCredit);
    const avail = Number(form.availablePoints);
    const pct = Number(form.ourSharePercentage);
    const totalPartnerPct = form.partnerSplits.reduce((s, p) => s + Number(p.sharePercentage || 0), 0);

    if (
      effectiveTotalCredit === '' ||
      form.availablePoints === '' ||
      !Number.isFinite(credit) ||
      !Number.isFinite(avail) ||
      !Number.isFinite(pct) ||
      pct < 0 ||
      pct > 100 ||
      totalPartnerPct > 100
    ) {
      setCalculated({
        finalPoints: 0,
        ourShareAmount: 0,
        partnerShareAmount: 0,
        netShareAmount: 0,
        uplinePercentage: 0,
        uplineAmount: 0,
        partnerSplits: [],
      });
      return;
    }

    const timer = setTimeout(async () => {
      setCalculating(true);
      try {
        const res = await api.post('/records/calculate', {
          totalCredit: credit,
          availablePoints: avail,
          deposit: Number(form.deposit || 0),
          withdraw: Number(form.withdraw || 0),
          ourSharePercentage: pct,
          site: form.site || '',
          partnerSplits: form.partnerSplits
            .filter((p) => p.partnerId)
            .map((p) => ({
              partnerId: p.partnerId,
              partnerName: p.partnerName || partnersList.find((x) => x._id === p.partnerId)?.partnerName || '',
              sharePercentage: Number(p.sharePercentage || 0),
            })),
        });
        if (res.data?.data) {
          setCalculated({
            finalPoints: res.data.data.finalPoints,
            ourShareAmount: res.data.data.ourShareAmount,
            partnerShareAmount: res.data.data.partnerShareAmount ?? 0,
            netShareAmount: res.data.data.netShareAmount ?? res.data.data.ourShareAmount,
            uplinePercentage: res.data.data.uplinePercentage ?? 0,
            uplineAmount: res.data.data.uplineAmount ?? 0,
            partnerSplits: res.data.data.partnerSplits || [],
          });
        }
      } catch {
        // ignore transient preview error
      } finally {
        setCalculating(false);
      }
    }, 80);

    return () => clearTimeout(timer);
  }, [open, effectiveTotalCredit, form.availablePoints, form.deposit, form.withdraw, form.ourSharePercentage, form.site, form.partnerSplits, partnersList]);

  useEffect(() => {
    if (!open || initialRecord) return;
    if (!form.username.trim() || !form.startDate || !form.site || !form.type) {
      setDuplicateWarning(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.post('/records/check-duplicate', {
          username: form.username.trim(),
          startDate: form.startDate,
          site: form.site,
          type: form.type,
        });
        if (res.data?.data?.hasDuplicate) {
          const existing = res.data.data.existingRecord;
          setDuplicateWarning(existing);
          const isUnmodified =
            (latestCreditAvailRef.current.totalCredit === '' ||
              latestCreditAvailRef.current.totalCredit === '0') &&
            latestCreditAvailRef.current.availablePoints === '';
          if (isUnmodified) {
            setForm((prev) => ({
              ...prev,
              totalCredit: String(existing.totalCredit ?? 0),
              availablePoints: String(existing.availablePoints ?? 0),
            }));
            setBaseLocked(true);
            setAllowDuplicate(true);
          }
        } else {
          setDuplicateWarning(null);
          setBaseLocked((wasLocked) => {
            if (wasLocked) {
              setForm((prev) => ({ ...prev, totalCredit: '0', availablePoints: '' }));
            }
            return false;
          });
        }
      } catch {
        setDuplicateWarning(null);
      }
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRecord, form.username, form.startDate, form.site, form.type]);

  const handleClientChange = (clientId) => {
    const selected = clients.find((c) => c._id === clientId);
    const wasLocked = baseLocked;
    setBaseLocked(false);
    setAllowDuplicate(false);
    if (!selected) {
      setForm((prev) => ({
        ...prev,
        clientId: '',
        username: prev.clientId ? '' : prev.username,
        ...(wasLocked ? { totalCredit: '0', availablePoints: '', addCreditPoints: '' } : {}),
      }));
      return;
    }

    const rawClientPartners =
      Array.isArray(selected.attachedPartners) && selected.attachedPartners.length > 0
        ? selected.attachedPartners.map((ap) => ({
            partnerId: ap.partnerId,
            partnerName: ap.partnerName,
            sharePercentage: ap.sharePercentage ?? 0,
          }))
        : selected.partner
        ? [
            {
              partnerId: selected.partner?._id || selected.partner,
              partnerName: selected.partner?.partnerName || '',
              sharePercentage: selected.partnerSharePercentage ?? 100,
            },
          ]
        : [];

    const clientPartners =
      rawClientPartners.length > 0 && rawClientPartners.every((p) => Number(p.sharePercentage || 0) === 0)
        ? computeEqualSplits(rawClientPartners, 100)
        : rawClientPartners;

    setAutoSplit(isEqualSplitGroup(clientPartners, 100));
    setForm((prev) => ({
      ...prev,
      clientId: selected._id,
      username: selected.username,
      ...(!initialRecord
        ? {
            totalCredit: '0',
            addCreditPoints: '',
            ...(wasLocked ? { availablePoints: '' } : {}),
          }
        : {}),
      type: selected.defaultType || prev.type,
      accountType: selected.defaultAccountType || prev.accountType,
      site: selected.defaultSite || prev.site,
      ourSharePercentage:
        selected.defaultSharePercentage !== undefined
          ? selected.defaultSharePercentage
          : prev.ourSharePercentage,
      partnerSplits: clientPartners,
      handledByPartnerId: clientPartners.some((p) => p.partnerId === prev.handledByPartnerId)
        ? prev.handledByPartnerId
        : '',
      remark: selected.defaultRemark || prev.remark,
    }));
  };

  const addPartnerSplit = (partnerObj) => {
    if (!partnerObj?._id) return;
    setForm((prev) => {
      if (prev.partnerSplits.some((p) => p.partnerId === partnerObj._id)) return prev;
      const nextRows = [
        ...prev.partnerSplits,
        {
          partnerId: partnerObj._id,
          partnerName: partnerObj.partnerName,
          sharePercentage: autoSplit ? 0 : getRemainingSharePercentage(prev.partnerSplits, 100),
        },
      ];
      return {
        ...prev,
        partnerSplits: autoSplit ? computeEqualSplits(nextRows, 100) : nextRows,
      };
    });
  };

  const updatePartnerSplit = (idx, field, val) => {
    if (field === 'sharePercentage') setAutoSplit(false);
    setForm((prev) => {
      const next = [...prev.partnerSplits];
      if (field === 'partnerId') {
        const pObj = partnersList.find((p) => p._id === val);
        const updated = {
          ...next[idx],
          partnerId: val,
          partnerName: pObj?.partnerName || '',
        };
        next[idx] = updated;
      } else {
        next[idx] = { ...next[idx], sharePercentage: val };
      }
      const nextHandledBy = next.some((p) => p.partnerId === prev.handledByPartnerId)
        ? prev.handledByPartnerId
        : '';
      return { ...prev, partnerSplits: next, handledByPartnerId: nextHandledBy };
    });
  };

  const removePartnerSplit = (idx) => {
    setForm((prev) => {
      const nextRows = prev.partnerSplits.filter((_, i) => i !== idx);
      const nextSplits = autoSplit ? computeEqualSplits(nextRows, 100) : nextRows;
      const nextHandledBy =
        nextSplits.length > 1 && nextSplits.some((p) => p.partnerId === prev.handledByPartnerId)
          ? prev.handledByPartnerId
          : '';
      return {
        ...prev,
        partnerSplits: nextSplits,
        handledByPartnerId: nextHandledBy,
      };
    });
  };

  const handleAutoSplitClick = () => {
    setAutoSplit(true);
    setForm((prev) => ({
      ...prev,
      partnerSplits: computeEqualSplits(prev.partnerSplits, 100),
    }));
  };

  const totalPartnerPct = Number(
    form.partnerSplits.reduce((s, p) => s + Number(p.sharePercentage || 0), 0).toFixed(2)
  );
  const partnerSplitMismatch =
    form.partnerSplits.length > 0 && Math.abs(totalPartnerPct - 100) >= 0.01;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (duplicateWarning && !allowDuplicate && !initialRecord) {
      toast.error('Potential duplicate record detected. Check "Confirm duplicate entry" to proceed.');
      return;
    }
    if (partnerSplitMismatch) {
      toast.error(`Combined partner share percentages must equal 100% (currently ${totalPartnerPct}%).`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        startDate: form.startDate,
        clientId: form.clientId || null,
        username: form.username.trim(),
        type: form.type,
        accountType: form.accountType,
        site: form.site,
        totalCredit: Number(effectiveTotalCredit),
        availablePoints: Number(form.availablePoints),
        deposit: Number(form.deposit || 0),
        withdraw: Number(form.withdraw || 0),
        ourSharePercentage: Number(form.ourSharePercentage),
        partnerSplits: form.partnerSplits
          .filter((p) => p.partnerId)
          .map((p) => ({
            partnerId: p.partnerId,
            partnerName: p.partnerName || '',
            sharePercentage: Number(p.sharePercentage || 0),
          })),
        handledByPartnerId: form.handledByPartnerId || null,
        paymentFormat: form.paymentFormat || '',
        paymentMethod: form.paymentMethod || '',
        ...(form.settledAmount !== '' ? { settledAmount: Number(form.settledAmount) } : {}),
        remark: form.remark,
        notes: form.notes.trim(),
        allowDuplicate,
      };

      if (initialRecord?._id) {
        await api.put(`/records/${initialRecord._id}`, payload);
        toast.success(`Updated record for "${payload.username}"`);
      } else {
        await api.post('/records', payload);
        toast.success(`Created record for "${payload.username}"`);
      }
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save record.'));
    } finally {
      setSaving(false);
    }
  };

  const ensureOptionInList = (options, currentVal) => {
    if (!currentVal) return options;
    const exists = options.some((o) => o.label === currentVal);
    if (exists) return options;
    return [{ _id: `legacy-${currentVal}`, label: currentVal }, ...options];
  };

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const payTakeLabel = (() => {
    const val = calculated.ourShareAmount;
    if (Math.abs(val) < 0.0001) return { text: 'Settled (0)', cls: 'text-slate-500' };
    const isPay = convention === 'POSITIVE_TAKE_FROM_CLIENT' ? val < 0 : val > 0;
    return isPay
      ? { text: `Pay to Client: ${formatCurrency(Math.abs(val), settings)}`, cls: 'text-amber-600' }
      : { text: `Take from Client: ${formatCurrency(Math.abs(val), settings)}`, cls: 'text-[#2E8B57]' };
  })();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialRecord ? 'Edit Account Record' : 'Add New Account Record'}
      subtitle="Final Points, Company Share, and individual Partner Pay/Take splits calculate automatically."
      maxWidth="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {duplicateWarning && !initialRecord && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 text-xs text-amber-900 dark:text-amber-200 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div>
                    <strong>Already Entered Today:</strong> A record already exists for{' '}
                    <strong>{duplicateWarning.username}</strong> on this date ({duplicateWarning.site} •{' '}
                    {duplicateWarning.type}).
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    <span>
                      Total Credit:{' '}
                      <strong className="font-mono">
                        {formatNumber(duplicateWarning.totalCredit ?? 0, settings)}
                      </strong>
                    </span>
                    <span>
                      Available Points:{' '}
                      <strong className="font-mono">
                        {formatNumber(duplicateWarning.availablePoints ?? 0, settings)}
                      </strong>
                    </span>
                    <span>
                      Final Points:{' '}
                      <strong className="font-mono">
                        {formatNumber(duplicateWarning.finalPoints ?? 0, settings)}
                      </strong>
                    </span>
                    <span>
                      Remark: <strong>{duplicateWarning.remark || 'PENDING'}</strong>
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setForm((prev) => ({
                    ...prev,
                    totalCredit: String(duplicateWarning.totalCredit ?? ''),
                    availablePoints: String(duplicateWarning.availablePoints ?? ''),
                  }));
                  setBaseLocked(true);
                  setAllowDuplicate(true);
                  setTimeout(() => addPointsInputRef.current?.focus(), 0);
                }}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-[#3CB371] text-white text-[11px] font-semibold hover:bg-[#2E8B57] flex items-center gap-1"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                Lock &amp; Add Points
              </button>
            </div>
            <label className="flex items-center gap-2 font-semibold pl-6 cursor-pointer">
              <input
                type="checkbox"
                checked={allowDuplicate}
                onChange={(e) => setAllowDuplicate(e.target.checked)}
                className="rounded border-amber-400 text-amber-600"
              />
              Create as a separate new entry anyway (existing Total Credit &amp; Available Points stay locked unless unlocked)
            </label>
          </div>
        )}

        {/* Row 1: Date & Client (Username only needed for Custom/Unlinked) */}
        <div className={`grid grid-cols-1 ${form.clientId ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-3`}>
          <div>
            <label className="block text-xs font-semibold mb-1">Start Date *</label>
            <input
              type="date"
              required
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Select Client (Auto-fills Partners & Defaults)</label>
            <select
              value={form.clientId}
              onChange={(e) => handleClientChange(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">-- Custom / Unlinked --</option>
              {clients.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.clientName} ({c.username})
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
                placeholder="Account username"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          )}
        </div>

        {/* Row 2: Master Data Dropdowns */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Type *</label>
            <select
              required
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Select Type</option>
              {ensureOptionInList(typeOptions, form.type).map((o) => (
                <option key={o._id} value={o.label}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Account Type *</label>
            <select
              required
              value={form.accountType}
              onChange={(e) => setForm({ ...form, accountType: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Select Account Type</option>
              {ensureOptionInList(accountTypeOptions, form.accountType).map((o) => (
                <option key={o._id} value={o.label}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Site *</label>
            <select
              required
              value={form.site}
              onChange={(e) => setForm({ ...form, site: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Select Site</option>
              {ensureOptionInList(siteOptions, form.site).map((o) => (
                <option key={o._id} value={o.label}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Remark *</label>
            <select
              required
              value={form.remark}
              onChange={(e) => setForm({ ...form, remark: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Select Remark</option>
              {ensureOptionInList(remarkOptions, form.remark).map((o) => (
                <option key={o._id} value={o.label}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 3: Total Credit, Add Credit Points, Available Points, Share % */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold flex items-center gap-1">
                {!initialRecord && <Lock className="w-3 h-3 text-slate-500" />}
                Total Credit *
              </label>
            </div>
            <input
              type="text"
              inputMode="decimal"
              required
              readOnly={!initialRecord}
              tabIndex={!initialRecord ? -1 : undefined}
              value={form.totalCredit === '' && !initialRecord ? '0' : form.totalCredit}
              onChange={(e) => {
                if (!initialRecord) return;
                setForm({ ...form, totalCredit: sanitizeNumberInput(e.target.value) });
              }}
              placeholder="0"
              className={`w-full px-3 py-2 text-sm font-mono rounded-xl border ${
                !initialRecord
                  ? 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 cursor-not-allowed'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800'
              }`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1 text-[#2E8B57] dark:text-[#8FBC8F]">
              Add Credit Points (+)
            </label>
            <input
              ref={addPointsInputRef}
              type="text"
              inputMode="decimal"
              value={form.addCreditPoints}
              onChange={(e) =>
                setForm({
                  ...form,
                  addCreditPoints: sanitizeNumberInput(e.target.value, { allowNegative: false }),
                })
              }
              placeholder="e.g., 50000"
              className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-[#8FBC8F] bg-[#F0FFF0]/50 dark:bg-[#142D20] focus:ring-2 focus:ring-[#3CB371]"
            />
            {Number(form.addCreditPoints || 0) > 0 && (
              <div className="text-[11px] font-semibold text-[#2E8B57] dark:text-[#8FBC8F] mt-1 tabular-nums">
                New Total: {formatNumber(effectiveTotalCredit || 0, settings)}
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold flex items-center gap-1">
                {baseLocked && <Lock className="w-3 h-3 text-amber-600" />}
                Available Points *
              </label>
              {baseLocked && (
                <button
                  type="button"
                  onClick={() => setBaseLocked(false)}
                  className="text-[11px] text-[#2E8B57] hover:underline font-semibold flex items-center gap-0.5"
                >
                  <Unlock className="w-3 h-3" /> Edit
                </button>
              )}
            </div>
            <input
              type="text"
              inputMode="decimal"
              required
              readOnly={baseLocked}
              value={form.availablePoints}
              onChange={(e) => setForm({ ...form, availablePoints: sanitizeNumberInput(e.target.value) })}
              placeholder="e.g., 404500"
              className={`w-full px-3 py-2 text-sm font-mono rounded-xl border ${
                baseLocked
                  ? 'border-amber-300 bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 cursor-not-allowed'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800'
              }`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Our Share (%) *</label>
            <input
              type="text"
              inputMode="decimal"
              required
              value={form.ourSharePercentage}
              onChange={(e) =>
                setForm({
                  ...form,
                  ourSharePercentage: sanitizeNumberInput(e.target.value, { allowNegative: false }),
                })
              }
              className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        </div>

        {/* Row 4: Deposit & Withdraw */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Deposit</label>
            <input
              type="text"
              inputMode="decimal"
              value={form.deposit}
              onChange={(e) => setForm({ ...form, deposit: sanitizeNumberInput(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Withdraw</label>
            <input
              type="text"
              inputMode="decimal"
              value={form.withdraw}
              onChange={(e) => setForm({ ...form, withdraw: sanitizeNumberInput(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        </div>

        {/* Multi-Partner Splits */}
        <div className="p-3.5 rounded-2xl bg-[#F0FFF0]/70 dark:bg-[#091510] border border-[#8FBC8F]/45 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
              Partner Splits ({form.partnerSplits.length}) — Total{' '}
              <span className={partnerSplitMismatch ? 'text-rose-600' : ''}>{totalPartnerPct}%</span>
              {partnerSplitMismatch && (
                <span className="ml-1.5 text-rose-600 font-semibold">
                  (
                  {totalPartnerPct < 100
                    ? `${Number((100 - totalPartnerPct).toFixed(2))}% left to 100%`
                    : `${Number((totalPartnerPct - 100).toFixed(2))}% over 100%`}
                  )
                </span>
              )}
            </span>
            <div className="flex items-center gap-2">
              {form.partnerSplits.length > 1 && (
                <button
                  type="button"
                  onClick={handleAutoSplitClick}
                  className="px-2.5 py-1 rounded-xl border border-[#8FBC8F] bg-white text-[#2E8B57] text-xs font-semibold hover:bg-[#F0FFF0]"
                >
                  Auto Split Equally
                </button>
              )}
              <PartnerSearchPicker
                partnersList={partnersList}
                usedPartnerIds={form.partnerSplits.map((p) => p.partnerId)}
                onSelect={addPartnerSplit}
              />
            </div>
          </div>
          {form.partnerSplits.length > 0 && (
            <>
              <div className="space-y-2">
                {form.partnerSplits.map((row, idx) => (
                  <div key={`${row.partnerId}-${idx}`} className="flex items-center gap-2">
                    <select
                      value={row.partnerId}
                      onChange={(e) => updatePartnerSplit(idx, 'partnerId', e.target.value)}
                      className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800"
                    >
                      {partnersList.map((p) => (
                        <option
                          key={p._id}
                          value={p._id}
                          disabled={form.partnerSplits.some((other, i) => i !== idx && other.partnerId === p._id)}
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
                          updatePartnerSplit(
                            idx,
                            'sharePercentage',
                            sanitizeNumberInput(e.target.value, { allowNegative: false })
                          )
                        }
                        className="w-full px-3 py-1.5 pr-6 text-xs font-mono rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePartnerSplit(idx)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              {form.partnerSplits.length > 1 && (
                <div className="pt-2 border-t border-[#8FBC8F]/30 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Cash / Settlement Handled By:
                  </label>
                  <select
                    value={form.handledByPartnerId}
                    onChange={(e) => setForm({ ...form, handledByPartnerId: e.target.value })}
                    className="px-3 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/50 bg-white dark:bg-slate-800"
                  >
                    <option value="">Company / Admin (Direct)</option>
                    {form.partnerSplits.map((sp) => {
                      const name = sp.partnerName || partnersList.find((x) => x._id === sp.partnerId)?.partnerName || 'Partner';
                      return (
                        <option key={sp.partnerId} value={sp.partnerId}>
                          {name} (Collected / Paid Client Cash)
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </>
          )}
        </div>

        {/* Live Calculation Output */}
        <div className="p-4 rounded-2xl bg-[#F0FFF0]/70 dark:bg-[#142D20] border border-[#8FBC8F]/45 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2E8B57] dark:text-[#8FBC8F]">
              <Calculator className="w-4 h-4" />
              <span>Automatic Calculation Output</span>
            </div>
            <div className="flex items-center gap-3">
              <span className={`text-xs font-bold ${payTakeLabel.cls}`}>{payTakeLabel.text}</span>
              {calculating && <span className="text-[11px] text-[#3CB371]">Calculating...</span>}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3 rounded-xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/35">
              <div className="text-[11px] font-semibold text-slate-500">FINAL POINTS</div>
              <div
                className={`text-lg font-bold mt-1 tabular-nums ${
                  calculated.finalPoints < 0 ? 'text-rose-600' : 'text-[#2E8B57]'
                }`}
              >
                {formatNumber(calculated.finalPoints, settings)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/35">
              <div className="text-[11px] font-semibold text-slate-500">
                {settings?.defaultShareLabel || 'OUR SHARE'} ({form.ourSharePercentage || 0}%)
              </div>
              <div className="text-lg font-bold mt-1 tabular-nums">
                {formatCurrency(calculated.ourShareAmount, settings)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/35">
              <div className="text-[11px] font-semibold text-slate-500">
                PARTNERS ({totalPartnerPct}%)
              </div>
              <div className="text-lg font-bold mt-1 tabular-nums text-[#2E8B57]">
                {formatCurrency(calculated.partnerShareAmount, settings)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/35">
              <div className="text-[11px] font-semibold text-slate-500">
                UPLINE ({calculated.uplinePercentage || 0}%)
              </div>
              <div className="text-lg font-bold mt-1 tabular-nums text-indigo-600 dark:text-indigo-400">
                {formatCurrency(calculated.uplineAmount || 0, settings)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/35">
              <div className="text-[11px] font-semibold text-slate-500">NET COMPANY SHARE</div>
              <div className="text-lg font-bold mt-1 tabular-nums">
                {formatCurrency(calculated.netShareAmount, settings)}
              </div>
            </div>
          </div>

          {Array.isArray(calculated.partnerSplits) && calculated.partnerSplits.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {calculated.partnerSplits.map((sp, i) => (
                <div
                  key={`${sp.partnerId || i}`}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#0F2419] border border-[#8FBC8F]/40 text-xs flex items-center gap-2"
                >
                  <span className="font-semibold">{sp.partnerName || 'Partner'} ({sp.sharePercentage}%):</span>
                  {sp.payTake?.direction === 'PAY_TO_CLIENT' ? (
                    <span className="font-bold text-amber-600">
                      Pays Client {formatCurrency(sp.payTake.amount, settings)}
                    </span>
                  ) : sp.payTake?.direction === 'TAKE_FROM_CLIENT' ? (
                    <span className="font-bold text-[#2E8B57]">
                      Gets From Client {formatCurrency(sp.payTake.amount, settings)}
                    </span>
                  ) : (
                    <span className="text-slate-400">{formatCurrency(sp.shareAmount, settings)}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">Notes (Optional)</label>
          <input
            type="text"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Optional internal note for this entry"
            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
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
            className="px-5 py-2 text-xs font-semibold rounded-xl bg-[#3CB371] hover:bg-[#2E8B57] text-white shadow-sm disabled:opacity-50"
          >
            {saving ? 'Saving Record...' : initialRecord ? 'Update Record' : 'Save Record'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

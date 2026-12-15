import React, { useState, useEffect, useRef } from 'react';
import { Trash2, UserCheck, Plus } from 'lucide-react';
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

  const [clients, setClients] = useState([]);
  const [partnersList, setPartnersList] = useState([]);
  const [autoSplit, setAutoSplit] = useState(true);
  const [ptsManuallyEdited, setPtsManuallyEdited] = useState(false);
  const [addTokensInput, setAddTokensInput] = useState('');
  const [existingRecord, setExistingRecord] = useState(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    startDate: toInputDateValue(new Date()),
    clientId: '',
    username: '',
    type: 'All Games',
    accountType: 'User',
    site: '',
    isDirectDeposit: false,
    deposit: '',
    totalCredit: '',
    availablePoints: '',
    ourSharePercentage: 100,
    partnerSplits: [],
    handledByPartnerId: '',
    notes: '',
  });

  const [calculated, setCalculated] = useState({
    finalPoints: 0,
    ourShareAmount: 0,
    partnerShareAmount: 0,
    partnerSplits: [],
  });
  const removedSiteNamesRef = useRef(new Set());

  const findPartnerForSite = (siteName, list = partnersList) => {
    const key = String(siteName || '').trim().toLowerCase();
    if (!key) return null;
    return (
      list.find(
        (p) =>
          String(p.partnerName || '').trim().toLowerCase() === key ||
          String(p.username || '').trim().toLowerCase() === key
      ) || null
    );
  };

  const applySiteToSplits = (prevSplits, nextSiteName, prevSiteName, list, shouldAutoSplit) => {
    const nextSitePartner = findPartnerForSite(nextSiteName, list);
    if (!nextSitePartner) return prevSplits;
    if (prevSplits.some((p) => p.partnerId === nextSitePartner._id)) return prevSplits;

    const prevSitePartner = findPartnerForSite(prevSiteName, list);
    if (prevSitePartner && prevSitePartner._id !== nextSitePartner._id) {
      const prevIdx = prevSplits.findIndex((p) => p.partnerId === prevSitePartner._id);
      if (prevIdx !== -1) {
        const replaced = [...prevSplits];
        replaced[prevIdx] = {
          ...replaced[prevIdx],
          partnerId: nextSitePartner._id,
          partnerName: nextSitePartner.partnerName,
        };
        return shouldAutoSplit ? computeEqualSplits(replaced, 100) : replaced;
      }
    }

    const nextRows = [
      ...prevSplits,
      {
        partnerId: nextSitePartner._id,
        partnerName: nextSitePartner.partnerName,
        sharePercentage: shouldAutoSplit ? 0 : getRemainingSharePercentage(prevSplits, 100),
      },
    ];
    return shouldAutoSplit ? computeEqualSplits(nextRows, 100) : nextRows;
  };

  useEffect(() => {
    if (!open) return;
    Promise.all([
      api.get('/clients/options', { params: { includeInactive: 'true' } }),
      api.get('/partners/options', { params: { includeSites: 'true' } }),
    ])
      .then(([cRes, pRes]) => {
        setClients(cRes.data?.data || []);
        setPartnersList(pRes.data?.data || []);
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setExistingRecord(null);
    setAddTokensInput('');
    removedSiteNamesRef.current = new Set();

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
                sharePercentage: initialRecord.partnerSharePercentage ?? 100,
              },
            ]
          : [];

      setAutoSplit(isEqualSplitGroup(initialSplits, 100));
      setPtsManuallyEdited(true);
      setForm({
        startDate: toInputDateValue(initialRecord.startDate),
        clientId: initialRecord.client?._id || initialRecord.client || '',
        username: initialRecord.username || '',
        type: initialRecord.type || typeOptions[0]?.label || 'All Games',
        accountType: initialRecord.accountType || accountTypeOptions[0]?.label || 'User',
        site: initialRecord.site || siteOptions[0]?.label || '',
        isDirectDeposit: Boolean(initialRecord.isDirectDeposit),
        deposit: String(initialRecord.deposit ?? 0),
        totalCredit: String(initialRecord.totalCredit ?? 0),
        availablePoints: String(initialRecord.availablePoints ?? 0),
        ourSharePercentage: initialRecord.ourSharePercentage ?? 100,
        partnerSplits: initialSplits,
        handledByPartnerId: initialRecord.handledByPartner?._id || initialRecord.handledByPartner || '',
        notes: initialRecord.notes || '',
      });
    } else {
      setAutoSplit(true);
      setPtsManuallyEdited(false);
      setForm({
        startDate: toInputDateValue(new Date()),
        clientId: '',
        username: '',
        type: typeOptions[0]?.label || 'All Games',
        accountType: accountTypeOptions[0]?.label || 'User',
        site: siteOptions[0]?.label || '',
        isDirectDeposit: false,
        deposit: '',
        totalCredit: '',
        availablePoints: '',
        ourSharePercentage: 100,
        partnerSplits: [],
        handledByPartnerId: '',
        notes: '',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRecord]);

  // One record per user: if client/username already has an active record, load it cleanly
  useEffect(() => {
    if (!open || initialRecord) return;
    if (!form.clientId && !form.username.trim()) {
      setExistingRecord(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/records/by-user', {
          params: {
            ...(form.clientId ? { clientId: form.clientId } : {}),
            ...(form.username.trim() ? { username: form.username.trim() } : {}),
          },
        });
        const existing = res.data?.data?.hasExisting ? res.data.data.existingRecord : null;
        if (existing) {
          setExistingRecord(existing);
          setPtsManuallyEdited(true);
          const existingSplits =
            Array.isArray(existing.partnerSplits) && existing.partnerSplits.length > 0
              ? existing.partnerSplits.map((sp) => ({
                  partnerId: sp.partner?._id || sp.partner || '',
                  partnerName: sp.partnerNameSnapshot || '',
                  sharePercentage: sp.sharePercentage ?? 0,
                }))
              : [];
          setAutoSplit(isEqualSplitGroup(existingSplits, 100));
          setForm((prev) => ({
            ...prev,
            accountType: existing.accountType || prev.accountType,
            site: existing.site || prev.site,
            isDirectDeposit: Boolean(existing.isDirectDeposit),
            deposit: String(existing.deposit ?? 0),
            totalCredit: String(existing.totalCredit ?? 0),
            availablePoints: String(existing.availablePoints ?? 0),
            ourSharePercentage: existing.ourSharePercentage ?? prev.ourSharePercentage,
            partnerSplits: existingSplits.length > 0 ? existingSplits : prev.partnerSplits,
            handledByPartnerId: existing.handledByPartner?._id || existing.handledByPartner || '',
            notes: existing.notes || '',
          }));
        } else {
          setExistingRecord(null);
        }
      } catch {
        setExistingRecord(null);
      }
    }, 180);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRecord, form.clientId, form.username]);

  // Auto-add selected Site to Partner Splits when creating
  useEffect(() => {
    if (!open || initialRecord || existingRecord || partnersList.length === 0 || !form.site) return;
    if (removedSiteNamesRef.current.has(form.site.trim().toLowerCase())) return;
    const sitePartner = findPartnerForSite(form.site, partnersList);
    if (!sitePartner) return;
    setForm((prev) => {
      if (prev.partnerSplits.some((p) => p.partnerId === sitePartner._id)) return prev;
      return {
        ...prev,
        partnerSplits: applySiteToSplits(prev.partnerSplits, prev.site, '', partnersList, autoSplit),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRecord, existingRecord, partnersList, form.site]);

  const effectiveCredit = form.isDirectDeposit
    ? 0
    : form.totalCredit === ''
    ? addTokensInput === ''
      ? ''
      : Math.max(0, Number(addTokensInput || 0))
    : Number(form.totalCredit || 0) + Math.max(0, Number(addTokensInput || 0));

  const effectiveDeposit = form.isDirectDeposit
    ? (form.deposit === '' ? 0 : Number(form.deposit || 0)) + Math.max(0, Number(addTokensInput || 0))
    : Number(form.deposit || 0);

  const effectiveAvail =
    form.availablePoints === ''
      ? form.isDirectDeposit
        ? form.deposit === ''
          ? ''
          : Number(effectiveDeposit)
        : effectiveCredit === ''
        ? ''
        : Number(effectiveCredit)
      : Number(form.availablePoints || 0) +
        (existingRecord || initialRecord ? Math.max(0, Number(addTokensInput || 0)) : 0);

  useEffect(() => {
    if (!open) return;
    const credit = Number(effectiveCredit);
    const avail = Number(effectiveAvail);
    const totalPartnerPct = form.partnerSplits.reduce((s, p) => s + Number(p.sharePercentage || 0), 0);

    if (
      (!form.isDirectDeposit && effectiveCredit === '') ||
      effectiveAvail === '' ||
      !Number.isFinite(credit) ||
      !Number.isFinite(avail) ||
      totalPartnerPct > 100
    ) {
      setCalculated({ finalPoints: 0, ourShareAmount: 0, partnerSplits: [] });
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await api.post('/records/calculate', {
          isDirectDeposit: Boolean(form.isDirectDeposit),
          totalCredit: credit,
          availablePoints: avail,
          deposit: effectiveDeposit,
          ourSharePercentage: Number(form.ourSharePercentage || 100),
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
            partnerSplits: res.data.data.partnerSplits || [],
          });
        }
      } catch {
        // ignore transient preview
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [open, effectiveCredit, effectiveAvail, form.ourSharePercentage, form.partnerSplits, partnersList]);

  const handleClientChange = (clientId) => {
    const selected = clients.find((c) => c._id === clientId);
    setExistingRecord(null);
    setAddTokensInput('');
    setPtsManuallyEdited(false);
    removedSiteNamesRef.current = new Set();

    if (!selected) {
      setForm((prev) => ({
        ...prev,
        clientId: '',
        username: prev.clientId ? '' : prev.username,
        totalCredit: '',
        availablePoints: '',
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

    const nextAutoSplit = isEqualSplitGroup(clientPartners, 100);
    setAutoSplit(nextAutoSplit);
    setForm((prev) => {
      const nextSite = selected.defaultSite || prev.site;
      const mergedSplits = applySiteToSplits(clientPartners, nextSite, '', partnersList, nextAutoSplit);
      return {
        ...prev,
        clientId: selected._id,
        username: selected.username,
        totalCredit: '',
        availablePoints: '',
        accountType: selected.defaultAccountType || prev.accountType,
        site: nextSite,
        ourSharePercentage:
          selected.defaultSharePercentage !== undefined ? selected.defaultSharePercentage : 100,
        partnerSplits: mergedSplits,
        handledByPartnerId: mergedSplits.some((p) => p.partnerId === prev.handledByPartnerId)
          ? prev.handledByPartnerId
          : '',
      };
    });
  };

  const handleSiteChange = (nextSite) => {
    if (nextSite) removedSiteNamesRef.current.delete(nextSite.trim().toLowerCase());
    setForm((prev) => ({
      ...prev,
      site: nextSite,
      partnerSplits: applySiteToSplits(prev.partnerSplits, nextSite, prev.site, partnersList, autoSplit),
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
      return { ...prev, partnerSplits: autoSplit ? computeEqualSplits(nextRows, 100) : nextRows };
    });
  };

  const updatePartnerSplit = (idx, field, val) => {
    if (field === 'sharePercentage') setAutoSplit(false);
    setForm((prev) => {
      const next = [...prev.partnerSplits];
      if (field === 'partnerId') {
        const pObj = partnersList.find((p) => p._id === val);
        next[idx] = { ...next[idx], partnerId: val, partnerName: pObj?.partnerName || '' };
      } else {
        next[idx] = { ...next[idx], sharePercentage: val };
      }
      return {
        ...prev,
        partnerSplits: next,
        handledByPartnerId: next.some((p) => p.partnerId === prev.handledByPartnerId)
          ? prev.handledByPartnerId
          : '',
      };
    });
  };

  const removePartnerSplit = (idx) => {
    setForm((prev) => {
      const removed = prev.partnerSplits[idx];
      if (removed?.partnerName) {
        removedSiteNamesRef.current.add(removed.partnerName.trim().toLowerCase());
      }
      const nextRows = prev.partnerSplits.filter((_, i) => i !== idx);
      const nextSplits = autoSplit ? computeEqualSplits(nextRows, 100) : nextRows;
      return {
        ...prev,
        partnerSplits: nextSplits,
        handledByPartnerId:
          nextSplits.length > 1 && nextSplits.some((p) => p.partnerId === prev.handledByPartnerId)
            ? prev.handledByPartnerId
            : '',
      };
    });
  };

  const handleAutoSplitClick = () => {
    setAutoSplit(true);
    setForm((prev) => ({ ...prev, partnerSplits: computeEqualSplits(prev.partnerSplits, 100) }));
  };

  const totalPartnerPct = Number(
    form.partnerSplits.reduce((s, p) => s + Number(p.sharePercentage || 0), 0).toFixed(2)
  );
  const isMasterAccount = String(form.accountType || '').trim().toLowerCase() === 'master';
  const partnerSplitMismatch =
    form.partnerSplits.length > 0 &&
    (isMasterAccount ? totalPartnerPct > 100.01 : Math.abs(totalPartnerPct - 100) >= 0.01);

  const activeRecord = initialRecord?._id ? initialRecord : existingRecord;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (partnerSplitMismatch) {
      toast.error(
        isMasterAccount
          ? `Partner splits cannot exceed 100% (currently ${totalPartnerPct}%).`
          : `Partner splits must equal 100% (currently ${totalPartnerPct}%).`
      );
      return;
    }

    const creditVal = form.isDirectDeposit ? 0 : Number(effectiveCredit || 0);
    const depositVal = form.isDirectDeposit ? Number(effectiveDeposit || 0) : Number(form.deposit || 0);
    const availVal =
      effectiveAvail === '' ? (form.isDirectDeposit ? depositVal : creditVal) : Number(effectiveAvail);
    const plDiff = availVal - creditVal;
    const autoRemark = Math.abs(plDiff) < 0.01 ? 'SETTLE' : 'PENDING';

    setSaving(true);
    try {
      const payload = {
        startDate: form.startDate || toInputDateValue(new Date()),
        clientId: form.clientId || null,
        username: form.username.trim(),
        type: form.type || 'All Games',
        accountType: form.accountType || 'User',
        site: form.site,
        isDirectDeposit: Boolean(form.isDirectDeposit),
        totalCredit: creditVal,
        deposit: depositVal,
        availablePoints: availVal,
        ourSharePercentage: Number(form.ourSharePercentage || 100),
        partnerSplits: form.partnerSplits
          .filter((p) => p.partnerId)
          .map((p) => ({
            partnerId: p.partnerId,
            partnerName: p.partnerName || '',
            sharePercentage: Number(p.sharePercentage || 0),
          })),
        remark: autoRemark,
        notes: form.notes.trim(),
      };

      if (activeRecord?._id) {
        await api.put(`/records/${activeRecord._id}`, payload);
        toast.success(`Updated account "${payload.username}"`);
      } else {
        await api.post('/records', payload);
        toast.success(`Created account "${payload.username}"`);
      }
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to save account.'));
    } finally {
      setSaving(false);
    }
  };

  const ensureOptionInList = (options, currentVal) => {
    if (!currentVal) return options;
    if (options.some((o) => o.label === currentVal)) return options;
    return [{ _id: `legacy-${currentVal}`, label: currentVal }, ...options];
  };

  const convention = settings?.calculationConfig?.payTakeConvention || 'POSITIVE_PAY_TO_CLIENT';
  const isPayUser =
    Math.abs(calculated.ourShareAmount) >= 0.01 &&
    (convention === 'POSITIVE_TAKE_FROM_CLIENT'
      ? calculated.ourShareAmount < 0
      : calculated.ourShareAmount > 0);
  const isTakeUser = Math.abs(calculated.ourShareAmount) >= 0.01 && !isPayUser;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={activeRecord ? `Update Account — ${activeRecord.username}` : 'Create Account'}
      subtitle="One entry per user. Partners lena when user loses, and dena when user wins."
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {existingRecord && !initialRecord && (
          <div className="px-3 py-2.5 rounded-xl bg-[#F0FFF0] dark:bg-[#142D20] border border-[#8FBC8F] text-xs text-[#2E8B57] dark:text-[#8FBC8F] flex items-center gap-2">
            <UserCheck className="w-4 h-4 shrink-0" />
            <span>
              Loaded existing account for <strong>{existingRecord.username}</strong> — changes update this single entry.
            </span>
          </div>
        )}

        {/* Row 1: Client / Username + Site + Account Type */}
        <div className={`grid grid-cols-1 ${form.clientId ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
          <div>
            <label className="block text-xs font-semibold mb-1">Client / User</label>
            <select
              value={form.clientId}
              onChange={(e) => handleClientChange(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">-- Custom Username --</option>
              {clients.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.clientName} ({c.username}){c.status === 'inactive' ? ' — Inactive' : ''}
                </option>
              ))}
            </select>
            {clients.find((c) => c._id === form.clientId)?.status === 'inactive' && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium mt-1">
                This client is currently marked Inactive.
              </p>
            )}
          </div>
          {!form.clientId && (
            <div>
              <label className="block text-xs font-semibold mb-1">Username *</label>
              <input
                type="text"
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="e.g., client1"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Site *</label>
            <select
              required
              value={form.site}
              onChange={(e) => handleSiteChange(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Select Site</option>
              {ensureOptionInList(siteOptions, form.site).map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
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
              {ensureOptionInList(accountTypeOptions, form.accountType).map((o) => (
                <option key={o._id} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Direct Deposit (No Credit) Toggle */}
        <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F0FFF0]/70 dark:bg-[#142D20] border border-[#8FBC8F]/45 text-xs font-semibold text-[#2E8B57] dark:text-[#8FBC8F] cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(form.isDirectDeposit)}
            onChange={(e) => {
              const checked = e.target.checked;
              setForm((prev) => ({
                ...prev,
                isDirectDeposit: checked,
                totalCredit: checked ? '0' : prev.totalCredit === '0' ? '' : prev.totalCredit,
                deposit: checked ? prev.deposit || prev.availablePoints || '' : prev.deposit,
                ...(!checked && !ptsManuallyEdited && !activeRecord
                  ? { availablePoints: prev.totalCredit }
                  : {}),
              }));
            }}
            className="rounded border-slate-300 text-[#3CB371]"
          />
          Direct Deposit (Client deposited cash directly — No Credit given)
        </label>

        {/* Row 2: Tokens Given (CR) OR Direct Deposit + Current Points (pts) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {form.isDirectDeposit ? (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold">Direct Deposit Money *</label>
                <span className="text-[11px] font-mono text-slate-400">CR: 0 (No Credit)</span>
              </div>
              <input
                type="text"
                inputMode="decimal"
                required
                value={form.deposit}
                onChange={(e) => {
                  const nextDep = sanitizeNumberInput(e.target.value, { allowNegative: false });
                  setForm((prev) => ({
                    ...prev,
                    totalCredit: '0',
                    deposit: nextDep,
                    ...(!ptsManuallyEdited && !activeRecord ? { availablePoints: nextDep } : {}),
                  }));
                }}
                placeholder="e.g., 100000"
                className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              {activeRecord && (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 flex items-center gap-0.5">
                    <Plus className="w-3 h-3 text-[#2E8B57]" /> Add deposit:
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={addTokensInput}
                    onChange={(e) =>
                      setAddTokensInput(sanitizeNumberInput(e.target.value, { allowNegative: false }))
                    }
                    placeholder="0"
                    className="w-28 px-2 py-1 text-xs font-mono rounded-lg border border-[#8FBC8F] bg-[#F0FFF0]/60 dark:bg-[#142D20]"
                  />
                  {Number(addTokensInput || 0) > 0 && (
                    <span className="text-[11px] font-semibold text-[#2E8B57]">
                      New Deposit: {formatNumber(effectiveDeposit || 0, settings)}
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold mb-1">Tokens Given (CR) *</label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={form.totalCredit}
                onChange={(e) => {
                  const nextCr = sanitizeNumberInput(e.target.value);
                  setForm((prev) => ({
                    ...prev,
                    totalCredit: nextCr,
                    ...(!ptsManuallyEdited && !activeRecord ? { availablePoints: nextCr } : {}),
                  }));
                }}
                placeholder="e.g., 500000"
                className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              {activeRecord && (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 flex items-center gap-0.5">
                    <Plus className="w-3 h-3 text-[#2E8B57]" /> Add tokens:
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={addTokensInput}
                    onChange={(e) =>
                      setAddTokensInput(sanitizeNumberInput(e.target.value, { allowNegative: false }))
                    }
                    placeholder="0"
                    className="w-28 px-2 py-1 text-xs font-mono rounded-lg border border-[#8FBC8F] bg-[#F0FFF0]/60 dark:bg-[#142D20]"
                  />
                  {Number(addTokensInput || 0) > 0 && (
                    <span className="text-[11px] font-semibold text-[#2E8B57]">
                      New CR: {formatNumber(effectiveCredit || 0, settings)}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold">Current Points in ID (pts) *</label>
              {(form.isDirectDeposit ? form.deposit !== '' : form.totalCredit !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setPtsManuallyEdited(false);
                    setAddTokensInput('');
                    setForm((prev) => ({
                      ...prev,
                      availablePoints: prev.isDirectDeposit ? prev.deposit : prev.totalCredit,
                    }));
                  }}
                  className="text-[11px] text-[#2E8B57] hover:underline font-semibold"
                >
                  {form.isDirectDeposit ? 'Same as Deposit' : 'Same as CR'}
                </button>
              )}
            </div>
            <input
              type="text"
              inputMode="decimal"
              required
              value={form.availablePoints}
              onChange={(e) => {
                setPtsManuallyEdited(true);
                setForm({ ...form, availablePoints: sanitizeNumberInput(e.target.value) });
              }}
              placeholder="e.g., 500000 or 550000"
              className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <div className="text-[10px] text-slate-400 mt-1">
              {form.isDirectDeposit
                ? 'Current points remaining in ID (0 = lost deposit; > 0 = Dena to client).'
                : 'Starts equal to CR (0 P/L). Update to 550000 if won or 450000 if lost.'}
            </div>
          </div>
        </div>

        {/* Partner Splits */}
        <div className="p-3.5 rounded-2xl bg-[#F0FFF0]/70 dark:bg-[#091510] border border-[#8FBC8F]/45 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#2E8B57] dark:text-[#8FBC8F]">
              Partner Splits ({form.partnerSplits.length}) — Total{' '}
              <span className={partnerSplitMismatch ? 'text-rose-600' : ''}>{totalPartnerPct}%</span>
              {isMasterAccount && (
                <span className="text-[10px] font-normal text-slate-500 ml-1.5">
                  (Optional for Master — up to 100%)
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
          )}
        </div>

        {/* Simple Plain-English Live Outcome */}
        <div
          className={`p-3.5 rounded-2xl border space-y-2 ${
            isPayUser
              ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
              : isTakeUser
              ? 'bg-[#F0FFF0] dark:bg-[#142D20] border-[#8FBC8F]'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
            <span className="text-slate-600 dark:text-slate-300">
              P/L:{' '}
              <span
                className={
                  calculated.finalPoints > 0
                    ? 'text-amber-600'
                    : calculated.finalPoints < 0
                    ? 'text-[#2E8B57]'
                    : 'text-slate-500'
                }
              >
                {calculated.finalPoints > 0 ? `+${formatNumber(calculated.finalPoints, settings)}` : formatNumber(calculated.finalPoints, settings)}
              </span>
            </span>
            {isPayUser ? (
              <span className="text-amber-700 dark:text-amber-300">
                User Lena {formatCurrency(Math.abs(calculated.ourShareAmount), settings)} from Partners
              </span>
            ) : isTakeUser ? (
              <span className="text-[#2E8B57] dark:text-[#8FBC8F]">
                Partners Lena {formatCurrency(Math.abs(calculated.ourShareAmount), settings)} from User
              </span>
            ) : (
              <span className="text-slate-500">Balanced (₹0 to Settle)</span>
            )}
          </div>
          {Array.isArray(calculated.partnerSplits) && calculated.partnerSplits.length > 0 && Math.abs(calculated.ourShareAmount) >= 0.01 && (
            <div className="flex flex-wrap gap-1.5">
              {calculated.partnerSplits.map((sp, i) => (
                <span
                  key={`${sp.partnerId || i}`}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0F2419] border border-slate-200 dark:border-slate-700 text-[11px]"
                >
                  <strong>{sp.partnerName}</strong> ({sp.sharePercentage}%):{' '}
                  {sp.payTake?.direction === 'PAY_TO_CLIENT' ? (
                    <span className="font-bold text-amber-600">
                      Dena {formatCurrency(sp.payTake.amount, settings)}
                    </span>
                  ) : (
                    <span className="font-bold text-[#2E8B57]">
                      Lena {formatCurrency(sp.payTake?.amount ?? Math.abs(sp.shareAmount || 0), settings)}
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>

        <input
          type="text"
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
          placeholder="Optional note..."
          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
        />

        <div className="flex justify-end gap-3 pt-1">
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
            {saving ? 'Saving...' : activeRecord ? 'Update Account' : 'Create Account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

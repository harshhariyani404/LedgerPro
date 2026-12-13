export function formatNumber(value, settings = {}) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  const format = settings?.numberFormat || 'en-IN';
  const decimals = settings?.calculationConfig?.decimalPlaces ?? 2;
  const hasFraction = Math.abs(num % 1) > 0.00001;
  const maxFraction = hasFraction ? decimals : 0;

  if (format === 'plain') {
    return hasFraction ? num.toFixed(decimals) : String(num);
  }
  return num.toLocaleString(format, {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFraction,
  });
}

export function formatCurrency(value, settings = {}) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return `${settings?.currencySymbol || '₹'}0`;
  const symbol = settings?.currencySymbol ?? '₹';
  const sign = num < 0 ? '-' : '';
  const formattedAbs = formatNumber(Math.abs(num), settings);
  return `${sign}${symbol}${formattedAbs}`;
}

export function formatDate(dateInput, format = 'DD/MM/YYYY') {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();

  if (format === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
  if (format === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTime(dateInput, dateFormat = 'DD/MM/YYYY') {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${formatDate(d, dateFormat)} ${time}`;
}

export function toInputDateValue(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function areDifferentDates(dateA, dateB) {
  if (!dateA || !dateB) return false;
  const a = toInputDateValue(dateA);
  const b = toInputDateValue(dateB);
  return Boolean(a && b && a !== b);
}

export function getStatusBadgeClass(statusOrRemark) {
  const key = String(statusOrRemark || '').trim().toUpperCase();
  if (key === 'SETTLE' || key === 'SETTLED' || key === 'ACTIVE') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (key === 'PENDING') {
    return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
  }
  if (key === 'HOLD') {
    return 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800';
  }
  if (key === 'CANCELLED' || key === 'CANCELED' || key === 'INACTIVE') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';
  }
  if (key === 'ARCHIVED') {
    return 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
}

/** Split `total` percentage (default 100) evenly across `rows`, absorbing rounding remainder in the last row. */
export function computeEqualSplits(rows, total = 100) {
  const n = rows.length;
  if (n === 0) return [];
  const base = Math.floor((total / n) * 100) / 100;
  const rem = Math.round((total - base * n) * 100) / 100;
  return rows.map((r, idx) => ({
    ...r,
    sharePercentage: idx === n - 1 ? Number((base + rem).toFixed(2)) : base,
  }));
}

/** Check whether partner rows are empty or match an equal split of `total`. */
export function isEqualSplitGroup(rows, total = 100) {
  if (!Array.isArray(rows) || rows.length === 0) return true;
  const expected = computeEqualSplits(rows, total);
  return rows.every(
    (r, idx) => Math.abs(Number(r.sharePercentage || 0) - expected[idx].sharePercentage) < 0.01
  );
}

/** Return remaining unallocated share percentage out of `total`, clamped at 0. */
export function getRemainingSharePercentage(rows, total = 100) {
  const used = (rows || []).reduce((sum, r) => sum + Number(r.sharePercentage || 0), 0);
  return Math.max(0, Number((total - used).toFixed(2)));
}

/** Parse stored `paymentMethod` strings like "Cash - Havala" into { method, subMethod }. */
export function parsePaymentMethod(value, options = []) {
  const raw = String(value || '').trim();
  if (!raw) return { method: '', subMethod: '' };
  const exact = options.find((o) => o.label === raw);
  if (exact) {
    return { method: exact.label, subMethod: '' };
  }
  const sepIdx = raw.indexOf(' - ');
  if (sepIdx > 0) {
    return {
      method: raw.slice(0, sepIdx).trim(),
      subMethod: raw.slice(sepIdx + 3).trim(),
    };
  }
  return { method: raw, subMethod: '' };
}

/** Format parent payment method and optional sub-part into a unified string. */
export function formatPaymentMethod(method, subMethod) {
  const m = String(method || '').trim();
  const s = String(subMethod || '').trim();
  if (!m) return '';
  return s ? `${m} - ${s}` : m;
}

/** Sanitize a text-mode numeric input so scrolling never alters values and invalid chars are stripped. */
export function sanitizeNumberInput(value, { allowNegative = true, allowDecimal = true } = {}) {
  let str = String(value ?? '');
  if (!str) return '';
  let out = '';
  let hasDot = false;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (ch === '-' && allowNegative && out.length === 0) {
      out += ch;
    } else if (ch === '.' && allowDecimal && !hasDot) {
      hasDot = true;
      out += ch;
    }
  }
  return out;
}

/** Generate a clean lowercase slug username from a display name (e.g., "Rahul Sharma" -> "rahul_sharma"). */
export function toAutoUsername(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Generate an uppercase code from a Master Data label (e.g., "All Games" -> "ALL_GAMES"). */
export function toAutoMasterCode(label) {
  return String(label || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

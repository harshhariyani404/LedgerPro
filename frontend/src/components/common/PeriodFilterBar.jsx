import React from 'react';
import { Calendar } from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { toInputDateValue } from '../../utils/formatters';

function getMondayAndSunday(dateStr) {
  const base = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) {
    const today = toInputDateValue(new Date());
    return { startDate: today, endDate: today };
  }
  const day = base.getDay(); // 0 = Sun, 1 = Mon...
  const diffToMon = (day + 6) % 7;
  const mon = new Date(base);
  mon.setDate(base.getDate() - diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  return {
    startDate: toInputDateValue(mon),
    endDate: toInputDateValue(sun),
  };
}

function getMonthBounds(monthStr) {
  const [yStr, mStr] = String(monthStr || '').split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const monthIdx = (Number(mStr) || new Date().getMonth() + 1) - 1;
  const first = new Date(year, monthIdx, 1);
  const last = new Date(year, monthIdx + 1, 0);
  return {
    startDate: toInputDateValue(first),
    endDate: toInputDateValue(last),
  };
}

function formatWeekPillLabel(startDate, endDate) {
  if (!startDate || !endDate) return '';
  const s = new Date(`${startDate}T00:00:00`);
  const nextMon = new Date(`${endDate}T00:00:00`);
  nextMon.setDate(nextMon.getDate() + 1);
  const fmt = (d) =>
    d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  return `${fmt(s)} – ${fmt(nextMon)} (Mon–Mon)`;
}

export default function PeriodFilterBar({
  periodMode = 'all',
  startDate = '',
  endDate = '',
  site = '',
  showSite = false,
  onChange,
  compact = false,
}) {
  const { getMasterOptions } = useSettings();
  const siteOptions = showSite ? getMasterOptions('SITE', { activeOnly: false }) : [];

  const emit = (next) => {
    onChange?.({
      periodMode,
      startDate,
      endDate,
      site,
      ...next,
    });
  };

  const handleModeChange = (nextMode) => {
    const today = toInputDateValue(new Date());
    if (nextMode === 'all') {
      emit({ periodMode: 'all', startDate: '', endDate: '' });
    } else if (nextMode === 'day') {
      const target = startDate || today;
      emit({ periodMode: 'day', startDate: target, endDate: target });
    } else if (nextMode === 'week') {
      const { startDate: s, endDate: e } = getMondayAndSunday(startDate || today);
      emit({ periodMode: 'week', startDate: s, endDate: e });
    } else if (nextMode === 'month') {
      const ym = (startDate || today).slice(0, 7);
      const { startDate: s, endDate: e } = getMonthBounds(ym);
      emit({ periodMode: 'month', startDate: s, endDate: e });
    } else {
      emit({ periodMode: 'custom', startDate, endDate });
    }
  };

  const clsInput = compact
    ? 'px-2 py-1 text-[11px] rounded-lg border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]'
    : 'px-2.5 py-1.5 text-xs rounded-xl border border-[#8FBC8F]/45 bg-[#F0FFF0]/50 dark:bg-[#091510]';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {showSite && (
        <select
          value={site}
          onChange={(e) => emit({ site: e.target.value })}
          className={`${clsInput} font-medium`}
        >
          <option value="">All Sites</option>
          {siteOptions.map((s) => (
            <option key={s._id} value={s.label}>
              {s.label}
            </option>
          ))}
        </select>
      )}

      <div className="inline-flex items-center p-0.5 rounded-xl bg-[#F0FFF0]/80 dark:bg-[#091510] border border-[#8FBC8F]/40">
        {[
          { id: 'all', label: 'All' },
          { id: 'day', label: 'Day' },
          { id: 'week', label: 'Weekly' },
          { id: 'month', label: 'Monthly' },
          { id: 'custom', label: 'Date' },
        ].map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => handleModeChange(m.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
              periodMode === m.id
                ? 'bg-[#3CB371] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#2E8B57]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {periodMode === 'day' && (
        <input
          type="date"
          value={startDate || toInputDateValue(new Date())}
          onChange={(e) => emit({ startDate: e.target.value, endDate: e.target.value })}
          className={clsInput}
        />
      )}

      {periodMode === 'week' && (
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={startDate || toInputDateValue(new Date())}
            onChange={(e) => {
              const { startDate: s, endDate: end } = getMondayAndSunday(e.target.value);
              emit({ startDate: s, endDate: end });
            }}
            className={clsInput}
          />
          {startDate && endDate && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F0FFF0] dark:bg-[#142D20] border border-[#8FBC8F]/40 text-[11px] font-semibold text-[#2E8B57] dark:text-[#8FBC8F]">
              <Calendar className="w-3 h-3" />
              {formatWeekPillLabel(startDate, endDate)}
            </span>
          )}
        </div>
      )}

      {periodMode === 'month' && (
        <input
          type="month"
          value={(startDate || toInputDateValue(new Date())).slice(0, 7)}
          onChange={(e) => {
            const { startDate: s, endDate: end } = getMonthBounds(e.target.value);
            emit({ startDate: s, endDate: end });
          }}
          className={clsInput}
        />
      )}

      {periodMode === 'custom' && (
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={startDate}
            onChange={(e) => emit({ startDate: e.target.value })}
            className={clsInput}
          />
          <span className="text-[11px] text-slate-400">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => emit({ endDate: e.target.value })}
            className={clsInput}
          />
        </div>
      )}
    </div>
  );
}

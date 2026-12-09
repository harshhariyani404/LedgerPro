import React from 'react';
import { parsePaymentMethod, formatPaymentMethod } from '../../utils/formatters';

/** Renders main Payment Method select and, when configured, a secondary Sub-Part selector. */
export default function PaymentMethodSelector({
  value,
  onChange,
  options = [],
  placeholder = '-- Select Method --',
}) {
  const { method, subMethod } = parsePaymentMethod(value, options);

  const mainOptions =
    method && !options.some((o) => o.label === method)
      ? [{ _id: `legacy-${method}`, label: method, subOptions: [] }, ...options]
      : options;

  const selectedOption = options.find((o) => o.label === method);
  const configuredSubs = Array.isArray(selectedOption?.subOptions)
    ? selectedOption.subOptions
    : [];
  const subOptionsList =
    subMethod && configuredSubs.length > 0 && !configuredSubs.includes(subMethod)
      ? [subMethod, ...configuredSubs]
      : configuredSubs;

  const handleMainChange = (nextMain) => {
    if (!nextMain) {
      onChange('');
      return;
    }
    const opt = options.find((o) => o.label === nextMain);
    const subs = Array.isArray(opt?.subOptions) ? opt.subOptions : [];
    onChange(subs.length > 0 ? formatPaymentMethod(nextMain, subs[0]) : nextMain);
  };

  const handleSubChange = (nextSub) => {
    onChange(formatPaymentMethod(method, nextSub));
  };

  return (
    <div className="space-y-1.5">
      <select
        value={method}
        onChange={(e) => handleMainChange(e.target.value)}
        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
      >
        <option value="">{placeholder}</option>
        {mainOptions.map((o) => (
          <option key={o._id} value={o.label}>
            {o.label}
          </option>
        ))}
      </select>

      {subOptionsList.length > 0 && (
        <select
          value={subMethod || subOptionsList[0]}
          onChange={(e) => handleSubChange(e.target.value)}
          aria-label="Payment Method Sub-Part"
          className="w-full px-3 py-1.5 text-xs font-semibold rounded-xl border border-[#8FBC8F]/60 bg-[#F0FFF0]/70 dark:bg-[#142D20] text-[#2E8B57] dark:text-[#8FBC8F]"
        >
          {subOptionsList.map((sub) => (
            <option key={sub} value={sub}>
              {sub}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

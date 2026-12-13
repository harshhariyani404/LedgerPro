import React from 'react';
import { formatCurrency } from '../../utils/formatters';

/** Renders who had Lena/Dena on a settled amount (User Lena vs Partners/Company Lena). */
export default function PayoutSummaryDisplay({ payoutSummary, settings, compact = false }) {
  if (!payoutSummary || !payoutSummary.direction || Number(payoutSummary.settledAmount || 0) <= 0) {
    return null;
  }

  const {
    direction,
    userGetsAmount = 0,
    partnersTotalGetsAmount = 0,
    companyGetsAmount = 0,
    companyPaysAmount = 0,
    partnerPayouts = [],
    interPartnerTransfers = [],
  } = payoutSummary;

  if (direction === 'PAY_TO_CLIENT') {
    return (
      <div className="space-y-1">
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800">
          User Lena {formatCurrency(userGetsAmount, settings)}
        </span>
        {!compact && partnerPayouts.length > 0 && (
          <div className="flex flex-wrap gap-1 text-[10px] text-slate-500">
            {partnerPayouts.map((pp, idx) => (
              <span
                key={`${pp.partnerId || pp.partnerName}-${idx}`}
                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800"
              >
                {pp.partnerName} Dena {formatCurrency(pp.amount, settings)}
              </span>
            ))}
            {companyPaysAmount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                Company Dena {formatCurrency(companyPaysAmount, settings)}
              </span>
            )}
          </div>
        )}
        {!compact && interPartnerTransfers.length > 0 && (
          <div className="flex flex-wrap gap-1 text-[10px]">
            {interPartnerTransfers.map((tr, idx) => (
              <span
                key={`${tr.fromPartnerId}-${tr.toPartnerId}-${idx}`}
                className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800"
              >
                {tr.fromPartnerName} → Dena {tr.toPartnerName} {formatCurrency(tr.amount, settings)}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  const totalReceived = Number((partnersTotalGetsAmount + companyGetsAmount).toFixed(2));
  const headingLabel =
    partnerPayouts.length > 0
      ? `Partners Lena ${formatCurrency(partnersTotalGetsAmount > 0 ? partnersTotalGetsAmount : totalReceived, settings)}`
      : `Company Lena ${formatCurrency(companyGetsAmount, settings)}`;

  return (
    <div className="space-y-1">
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0FFF0] text-[#2E8B57] border border-[#8FBC8F] dark:bg-[#173526] dark:text-[#8FBC8F]">
        {headingLabel}
      </span>
      {!compact && partnerPayouts.length > 0 && (
        <div className="flex flex-wrap gap-1 text-[10px] text-slate-600 dark:text-slate-300">
          {partnerPayouts.map((pp, idx) => (
            <span
              key={`${pp.partnerId || pp.partnerName}-${idx}`}
              className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/50"
            >
              {pp.partnerName}: {formatCurrency(pp.amount, settings)}
            </span>
          ))}
          {companyGetsAmount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
              Company: {formatCurrency(companyGetsAmount, settings)}
            </span>
          )}
        </div>
      )}
      {!compact && interPartnerTransfers.length > 0 && (
        <div className="flex flex-wrap gap-1 text-[10px]">
          {interPartnerTransfers.map((tr, idx) => (
            <span
              key={`${tr.fromPartnerId}-${tr.toPartnerId}-${idx}`}
              className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800"
            >
              {tr.fromPartnerName} → pays {tr.toPartnerName} {formatCurrency(tr.amount, settings)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

import {
  formatJobAcceptedMoney,
  resolveJobAcceptedPaymentBreakdown,
} from '../../lib/jobAcceptedPaymentDisplay'

/**
 * Full payment breakdown for job detail (not used on list rows).
 * @param {{
 *   q: Record<string, unknown>,
 *   compact?: boolean,
 *   className?: string,
 * }} props
 */
export default function JobAcceptedPaymentBreakdown({ q, compact = false, className = '' }) {
  const b = resolveJobAcceptedPaymentBreakdown(q)
  const lineCls = compact
    ? 'text-[10px] leading-snug text-slate-700'
    : 'text-sm text-slate-800'
  const labelCls = compact ? 'text-slate-500' : 'text-slate-600'
  const valCls = 'tabular-nums font-semibold text-slate-900'
  const driverCls = 'tabular-nums font-semibold text-violet-900'
  const feeCls = 'tabular-nums font-semibold text-emerald-800'
  const balCls = 'tabular-nums font-semibold text-amber-800'
  const mutedCls = 'tabular-nums text-slate-500 line-through decoration-slate-400'

  function Line({ label, value, valueClassName = valCls }) {
    return (
      <p className={lineCls}>
        <span className={labelCls}>{label}:</span> <span className={valueClassName}>{value}</span>
      </p>
    )
  }

  const showDefaultCompare =
    b.manualPayoutOverride &&
    b.defaultDriverPayout != null &&
    b.driverPayout != null &&
    Math.abs(b.defaultDriverPayout - b.driverPayout) > 0.009

  if (!compact) {
    return (
      <div className={`space-y-3 ${className}`.trim()}>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Customer total</p>
          <p className="mt-0.5 text-2xl font-bold tabular-nums text-brand-700">
            {formatJobAcceptedMoney(b.customerTotal)}
          </p>
          <p className="mt-1 text-[12px] text-slate-600">
            Paid <span className="font-semibold tabular-nums text-slate-900">{formatJobAcceptedMoney(b.paid)}</span>
            <span className="text-slate-300"> · </span>
            Balance due{' '}
            <span className="font-semibold tabular-nums text-amber-800">{formatJobAcceptedMoney(b.remaining)}</span>
          </p>
        </div>
        <div className="rounded-xl border border-violet-100 bg-violet-50/50 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-violet-800">Driver payout</p>
            {b.payoutIsEstimated || b.warning ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-950">
                Estimate only — not saved
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-lg font-bold tabular-nums text-violet-900">
            {formatJobAcceptedMoney(b.driverPayout)}
          </p>
          {showDefaultCompare ? (
            <p className="mt-0.5 text-[11px] text-slate-500">
              Default <span className={mutedCls}>{formatJobAcceptedMoney(b.defaultDriverPayout)}</span>
            </p>
          ) : null}
          <p className="mt-2 text-[12px] text-slate-600">
            Platform fee{' '}
            <span className="font-semibold tabular-nums text-emerald-800">{formatJobAcceptedMoney(b.platformFee)}</span>
            <span className="text-slate-300"> · </span>
            Deduction <span className="font-semibold text-slate-800">{b.deductionLabel}</span>
          </p>
          {b.marketplaceSettingsApplied ? (
            <p className="mt-0.5 text-[11px] text-slate-500">{b.deductionSourceCaption}</p>
          ) : null}
        </div>
        {b.payoutOverrideNote ? (
          <p className="text-xs italic text-slate-600">Override note: {b.payoutOverrideNote}</p>
        ) : null}
        {b.warning ? <p className="text-xs font-medium leading-snug text-amber-800">{b.warning}</p> : null}
      </div>
    )
  }

  return (
    <div className={`space-y-0.5 text-right ${className}`.trim()}>
      <Line label="Customer total" value={formatJobAcceptedMoney(b.customerTotal)} />
      {showDefaultCompare ? (
        <Line label="Default payout" value={formatJobAcceptedMoney(b.defaultDriverPayout)} valueClassName={mutedCls} />
      ) : null}
      <Line
        label={b.manualPayoutOverride ? 'Manual payout' : 'Driver payout'}
        value={formatJobAcceptedMoney(b.driverPayout)}
        valueClassName={driverCls}
      />
      {showDefaultCompare && b.defaultPlatformFee != null ? (
        <Line
          label="Default platform fee"
          value={formatJobAcceptedMoney(b.defaultPlatformFee)}
          valueClassName={mutedCls}
        />
      ) : null}
      <Line label="Platform fee" value={formatJobAcceptedMoney(b.platformFee)} valueClassName={feeCls} />
      <Line label="Balance" value={formatJobAcceptedMoney(b.remaining)} valueClassName={balCls} />
      {b.paid != null ? <Line label="Paid" value={formatJobAcceptedMoney(b.paid)} /> : null}
      <p className={`${lineCls} mt-1`}>
        <span className={labelCls}>Deduction rule:</span>{' '}
        <span className="font-medium text-slate-900">{b.deductionLabel}</span>
        {b.marketplaceSettingsApplied ? (
          <span className="block text-[11px] font-normal text-slate-500">{b.deductionSourceCaption}</span>
        ) : null}
      </p>
      {b.payoutOverrideNote ? (
        <p className={`${lineCls} mt-1 italic text-slate-600`}>Override note: {b.payoutOverrideNote}</p>
      ) : null}
      {b.warning ? (
        <p className="mt-1 text-xs font-medium leading-snug text-amber-800">{b.warning}</p>
      ) : null}
    </div>
  )
}

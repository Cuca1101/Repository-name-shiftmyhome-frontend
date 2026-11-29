/**
 * Shared visual atoms for compact ShiftMyHome admin job lists (Available / Accepted / Completed).
 * Presentation only — no booking or pricing logic.
 */

import TruncatedAddressText from './TruncatedAddressText'

/**
 * Make a whole job row / card open details on click or Enter/Space.
 * Skips interactive controls (links, buttons, inputs, Edit payout, etc.).
 * @param {(to: string) => void} navigate
 * @param {string} href
 */
export function jobRowOpenProps(navigate, href) {
  const to = String(href || '').trim()
  return {
    role: 'link',
    tabIndex: 0,
    'aria-label': 'Open job details',
    onClick: (event) => {
      if (!to || event.defaultPrevented) return
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('a, button, input, select, textarea, label, [data-row-stop]')) return
      navigate(to)
    },
    onKeyDown: (event) => {
      if (!to) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      navigate(to)
    },
  }
}

/**
 * Available Jobs row grid:
 * - mobile/tablet: stacked (handled in component)
 * - laptop (lg): full 6 columns
 * - desktop (xl): roomier 6 columns
 */
export const AVAILABLE_JOB_ROW_GRID =
  'lg:grid lg:grid-cols-[minmax(11rem,1.15fr)_minmax(8rem,1fr)_minmax(8rem,1fr)_minmax(7rem,0.8fr)_minmax(7.5rem,0.9fr)_minmax(9rem,0.85fr)] lg:items-start lg:gap-3 xl:grid-cols-[minmax(12rem,1.2fr)_minmax(9rem,1fr)_minmax(9rem,1fr)_minmax(7.5rem,0.85fr)_minmax(8rem,0.95fr)_minmax(10rem,0.9fr)] xl:items-center xl:gap-4'

/** Pale-blue table header row classes (mockup). */
export const JOB_TABLE_HEAD_ROW =
  'border-b border-brand-100/90 bg-[#E8F1FF] text-left text-[10px] font-bold uppercase tracking-wide text-slate-600'

/** White card shell wrapping job tables / compact lists. */
export const JOB_TABLE_SHELL =
  'overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]'

/** Primary list CTA (Assign driver / View job). */
export const JOB_PRIMARY_BTN =
  'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-50 sm:min-h-[36px]'

/** Secondary outline button. */
export const JOB_OUTLINE_BTN =
  'inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 sm:min-h-[36px]'

/**
 * @param {unknown} address
 */
export function extractPostcode(address) {
  const s = String(address ?? '').trim()
  const pc = s.match(/([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\s*$/i)
  return pc ? pc[1].toUpperCase() : null
}

/**
 * @param {unknown} address
 */
export function cityFromAddress(address) {
  const s = String(address || '').trim()
  if (!s) return '—'
  const parts = s.split(',').map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 2) {
    const candidate = parts[parts.length - 2]
    if (candidate && !/^[A-Z]{1,2}\d/i.test(candidate)) return candidate
  }
  return parts[0] || '—'
}

/**
 * Street line without trailing city/postcode when possible.
 * @param {unknown} address
 */
export function streetFromAddress(address) {
  const s = String(address || '').trim()
  if (!s) return ''
  const parts = s.split(',').map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 2) return parts.slice(0, -1).join(', ')
  return s
}

/**
 * Collection / delivery location cell — coloured city·postcode + grey street.
 * @param {{
 *   address: unknown,
 *   variant?: 'collection' | 'delivery',
 *   className?: string,
 *   dense?: boolean,
 * }} props
 */
export function JobLocationCell({ address, variant = 'collection', className = '', dense = false }) {
  const city = cityFromAddress(address)
  const pc = extractPostcode(address)
  const street = streetFromAddress(address)
  const titleTone = variant === 'delivery' ? 'text-sky-700' : 'text-emerald-700'
  const headline =
    city !== '—' && pc ? `${city} · ${pc}` : pc || (city !== '—' ? city : '—')

  return (
    <div className={`min-w-0 ${className}`.trim()}>
      <p className={`truncate font-bold leading-snug ${titleTone} ${dense ? 'text-[12px]' : 'text-[13px]'}`}>
        {headline}
      </p>
      {street ? (
        <p
          className={`mt-0.5 leading-snug text-slate-500 ${dense ? 'line-clamp-1 text-[10px]' : 'line-clamp-2 text-[11px]'}`}
          title={String(address || '')}
        >
          <TruncatedAddressText address={street} maxLen={dense ? 40 : 56} className="inline" />
        </p>
      ) : null}
    </div>
  )
}

/**
 * Compact payment stack for list rows (mockup: Total / Paid / Due).
 * @param {{
 *   total: string,
 *   paid: string,
 *   due: string,
 *   badge?: import('react').ReactNode,
 *   className?: string,
 *   compact?: boolean,
 * }} props
 */
export function JobPaymentCell({ total, paid, due, badge = null, className = '', compact = false }) {
  if (compact) {
    return (
      <div className={`min-w-0 ${className}`.trim()}>
        <p className="text-[15px] font-bold tabular-nums leading-none text-brand-600">{total}</p>
        <p className="mt-1 text-[11px] leading-snug text-slate-600">
          Paid <span className="font-semibold tabular-nums text-slate-800">{paid}</span>
          <span className="text-slate-300"> · </span>
          Due <span className="font-semibold tabular-nums text-slate-800">{due}</span>
        </p>
        {badge ? <div className="mt-1.5">{badge}</div> : null}
      </div>
    )
  }

  return (
    <div className={`min-w-0 ${className}`.trim()}>
      <p className="text-[16px] font-bold tabular-nums leading-none text-brand-600">{total}</p>
      <div className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-slate-600">
        <p>
          Total <span className="font-semibold tabular-nums text-slate-800">{total}</span>
        </p>
        <p>
          Paid <span className="font-semibold tabular-nums text-slate-800">{paid}</span>
        </p>
        <p>
          Due <span className="font-semibold tabular-nums text-slate-800">{due}</span>
        </p>
      </div>
      {badge ? <div className="mt-1.5">{badge}</div> : null}
    </div>
  )
}

/**
 * Driver payout amount (purple accent).
 * @param {{ amount: string, hint?: import('react').ReactNode, className?: string }} props
 */
export function JobDriverPayCell({ amount, hint = null, className = '' }) {
  return (
    <div className={`min-w-0 ${className}`.trim()}>
      <p className="text-[15px] font-bold tabular-nums text-violet-700">{amount}</p>
      {hint}
    </div>
  )
}

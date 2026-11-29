/**
 * Shared visual atoms for compact ShiftMyHome admin job lists (Available / Accepted / Completed).
 * Presentation only — no booking or pricing logic.
 */

import TruncatedAddressText from './TruncatedAddressText'

/** Pale-blue table header row classes (mockup). */
export const JOB_TABLE_HEAD_ROW =
  'border-b border-brand-100 bg-brand-50 text-left text-[10px] font-bold uppercase tracking-wide text-slate-600'

/** White card shell wrapping job tables / compact lists. */
export const JOB_TABLE_SHELL =
  'overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]'

/** Primary list CTA (Assign driver / View job). */
export const JOB_PRIMARY_BTN =
  'inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-50'

/** Secondary outline button. */
export const JOB_OUTLINE_BTN =
  'inline-flex min-h-[34px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50'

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
 * }} props
 */
export function JobLocationCell({ address, variant = 'collection', className = '' }) {
  const city = cityFromAddress(address)
  const pc = extractPostcode(address)
  const street = streetFromAddress(address)
  const titleTone = variant === 'delivery' ? 'text-sky-800' : 'text-emerald-800'
  const headline =
    city !== '—' && pc ? `${city} · ${pc}` : pc || (city !== '—' ? city : '—')

  return (
    <div className={`min-w-0 ${className}`.trim()}>
      <p className={`truncate text-[12px] font-bold leading-snug ${titleTone}`}>{headline}</p>
      {street ? (
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500" title={String(address || '')}>
          <TruncatedAddressText address={street} maxLen={56} className="inline" />
        </p>
      ) : null}
    </div>
  )
}

/**
 * Compact payment stack for list rows.
 * @param {{
 *   total: string,
 *   paid: string,
 *   due: string,
 *   badge?: import('react').ReactNode,
 *   className?: string,
 * }} props
 */
export function JobPaymentCell({ total, paid, due, badge = null, className = '' }) {
  return (
    <div className={`min-w-0 ${className}`.trim()}>
      <p className="text-[15px] font-bold tabular-nums leading-none text-brand-700">{total}</p>
      <p className="mt-1 text-[11px] leading-snug text-slate-600">
        Paid <span className="font-semibold tabular-nums text-slate-800">{paid}</span>
        <span className="text-slate-300"> · </span>
        Due <span className="font-semibold tabular-nums text-slate-800">{due}</span>
      </p>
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
      <p className="text-[14px] font-bold tabular-nums text-violet-900">{amount}</p>
      {hint}
    </div>
  )
}

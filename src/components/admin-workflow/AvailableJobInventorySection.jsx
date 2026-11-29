import { useMemo } from 'react'
import {
  buildAvailableJobInventoryDisplayRows,
  summarizeAvailableJobInventory,
} from '../../lib/availableJobInventoryDisplay'

const cardShell = 'overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]'
const NOT_RECORDED = 'Not recorded'

/** @param {unknown} v */
function volumeText(v) {
  const s = String(v ?? '').trim()
  return s && s !== '—' ? s : NOT_RECORDED
}

/**
 * Inventory block for Available Job Details only — table + summary cards.
 * @param {{ quote: Record<string, unknown>, compact?: boolean }} props
 */
export default function AvailableJobInventorySection({ quote, compact = false }) {
  const rows = useMemo(() => buildAvailableJobInventoryDisplayRows(quote), [quote])
  const summary = useMemo(() => summarizeAvailableJobInventory(rows), [rows])

  return (
    <section className={compact ? '' : cardShell}>
      <div className={`flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between ${compact ? 'border-b border-slate-100 px-3 py-2.5 sm:px-4' : 'gap-3 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-slate-50/80 px-5 py-4 sm:px-6'}`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
          {compact ? null : <InventoryIcon />}
          <div className="min-w-0">
            <h3 className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Inventory</h3>
            {compact ? (
              <p className="mt-0.5 text-[12px] font-semibold text-slate-700">
                {summary.itemCount} item type{summary.itemCount === 1 ? '' : 's'}
                <span className="text-slate-300"> · </span>
                {summary.qtyTotal} item{summary.qtyTotal === 1 ? '' : 's'}
                <span className="text-slate-300"> · </span>
                {volumeText(summary.volumeLabel)}
              </p>
            ) : (
              <p className="mt-0.5 text-sm font-semibold text-slate-800">Items & cubic capacity</p>
            )}
          </div>
        </div>
        {compact ? null : (
          <p className="text-xs text-slate-500 sm:text-right">Display only — stored quote data is unchanged.</p>
        )}
      </div>

      <div className={compact ? 'px-3 pb-3 sm:px-4' : 'bg-slate-50/40 p-5 sm:p-6'}>
        {rows.length === 0 ? (
          <p className="rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-sm leading-relaxed text-slate-600">
            No inventory line items could be parsed for this job. Check Notes or raw debug if the customer pasted a
            free-text list.
          </p>
        ) : (
          <>
            {compact ? null : <SummaryStrip summary={summary} compact={compact} />}
            <InventoryTable rows={rows} />
          </>
        )}
      </div>
    </section>
  )
}

function InventoryIcon() {
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
      <BoxStackIcon className="h-5 w-5" />
    </div>
  )
}

/** @param {{ summary: { itemCount: number, qtyTotal: number, volumeLabel: string, missingVolumeRows: number }, compact?: boolean }} props */
function SummaryStrip({ summary, compact = false }) {
  const missing = summary.missingVolumeRows
  const cards = [
    { label: 'Total items', value: summary.itemCount, note: '' },
    { label: 'Total quantity', value: summary.qtyTotal, note: '' },
    {
      label: 'Total volume',
      value: volumeText(summary.volumeLabel),
      note:
        missing > 0 && summary.volumeLabel !== '—'
          ? `${missing} item${missing === 1 ? '' : 's'} without a saved volume not included`
          : '',
    },
  ]

  return (
    <div className={`grid gap-2 sm:grid-cols-3 ${compact ? 'mb-3' : 'mb-5 gap-3'}`}>
      {cards.map((c) => (
        <div
          key={c.label}
          className={`rounded-lg border border-slate-200/90 bg-white shadow-sm ${compact ? 'px-3 py-2' : 'rounded-xl px-4 py-3.5 ring-1 ring-slate-900/[0.03]'}`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{c.label}</p>
          <p className={`font-bold tabular-nums tracking-tight text-slate-900 ${compact ? 'mt-0.5 text-sm' : 'mt-1.5 text-2xl'}`}>{c.value}</p>
          {c.note ? <p className="mt-1 text-xs text-amber-700">{c.note}</p> : null}
        </div>
      ))}
    </div>
  )
}

/** @param {{ rows: { name: string, qty: number | string, unitVolume?: string, volume: string, sizeType: string }[] }} props */
function InventoryTable({ rows }) {
  return (
    <>
      <ul className="space-y-2.5 md:hidden">
        {rows.map((r, i) => (
          <li
            key={`${r.name}-${i}`}
            className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm ring-1 ring-slate-900/[0.02]"
          >
            <p className="font-semibold leading-snug text-slate-900">{r.name}</p>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="font-semibold text-slate-500">Qty</dt>
                <dd className="mt-0.5 tabular-nums font-medium text-slate-900">{r.qty}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-500">Per item</dt>
                <dd className="mt-0.5 tabular-nums font-medium text-slate-900">{volumeText(r.unitVolume)}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-500">Line volume</dt>
                <dd className="mt-0.5 tabular-nums font-medium text-slate-900">{volumeText(r.volume)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="font-semibold text-slate-500">Size / type</dt>
                <dd className="mt-0.5 truncate font-medium text-slate-800" title={String(r.sizeType)}>
                  {r.sizeType}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto rounded-xl border border-slate-200/90 bg-white shadow-sm ring-1 ring-slate-900/[0.03] md:block">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-brand-100 bg-brand-50 text-[11px] font-bold uppercase tracking-wide text-slate-600">
              <th className="px-5 py-3.5">Item</th>
              <th className="w-16 px-4 py-3.5 text-right">Qty</th>
              <th className="w-28 px-4 py-3.5 text-right">Each (m³)</th>
              <th className="w-28 px-4 py-3.5 text-right">Total (m³)</th>
              <th className="px-5 py-3.5">Size</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, i) => (
              <tr
                key={`${r.name}-${i}`}
                className={`transition-colors hover:bg-brand-50/30 ${i % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}`}
              >
                <td className="px-5 py-3.5 font-medium leading-snug text-slate-900">{r.name}</td>
                <td className="px-4 py-3.5 text-right tabular-nums text-slate-800">{r.qty}</td>
                <td className="px-4 py-3.5 text-right tabular-nums text-slate-800">{volumeText(r.unitVolume)}</td>
                <td className="px-4 py-3.5 text-right tabular-nums text-slate-800">{volumeText(r.volume)}</td>
                <td className="px-5 py-3.5 text-slate-600">{r.sizeType}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function BoxStackIcon({ className = 'h-5 w-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="m21 16-6 3V5l6-3v14ZM9 19V8l6-3v11M9 19 3 16V2l6 3M9 19l6-3" />
    </svg>
  )
}

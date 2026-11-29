import { Link } from 'react-router-dom'
import { formatDateUK } from '../../lib/formatDateDisplay'
import { formatMoveArrivalSummary, formatVolumeAndCrew } from '../../lib/quoteJobAdminModel'
import { dispatchWorkflowBadge } from '../../lib/jobDispatchTimeline'
import { resolveQuoteCollectionAddress, resolveQuoteDeliveryAddress } from '../../lib/quoteAddressResolve'
import { liftReadable } from '../../lib/adminJobQuoteDetailsViewModel'
import TruncatedAddressText from './TruncatedAddressText'
import JobDispatchRouteMap from './JobDispatchRouteMap'
import JobDispatchOpsTimeline from './JobDispatchOpsTimeline'
import JobLocationHistoryPanel from './JobLocationHistoryPanel'
import JobDriverAssignmentPanel from './JobDriverAssignmentPanel'
import JobAdjustmentsPanel from './JobAdjustmentsPanel'
import GenerateJobSheetButton from './GenerateJobSheetButton'
import JobStatusBadge from './JobStatusBadge'
import { resolveCustomerPaymentSummary } from '../../lib/customerPaymentSummary'
import { CustomerIdentitySummary } from '../admin/CustomerKindBadge'
import SendRemainingBalanceEmailButton from '../admin/SendRemainingBalanceEmailButton'

function money(n) {
  if (n == null || n === '') return '—'
  return `£${Number(n).toFixed(2)}`
}

/**
 * @param {{
 *   q: Record<string, unknown>,
 *   vm: Record<string, unknown> | null,
 *   fin: { customerTotal: number|null, paid: number, remaining: number|null } | null,
 *   overrides: Record<string, unknown>,
 *   linkedJob?: Record<string, unknown> | null,
 *   assignment?: { status?: string, updated_at?: string } | null,
 *   workflow?: { workflow_status?: string, workflow_at?: string } | null,
 *   statusHistory?: Array<{ status: string, created_at: string }>,
 *   adjustments: import('../../lib/jobAdjustments.js').JobAdjustmentRow[],
 *   onAdjustmentsChange: (next: import('../../lib/jobAdjustments.js').JobAdjustmentRow[]) => void,
 *   adjSum: number,
 *   terminal: boolean,
 *   backHref: string,
 *   backLabel: string,
 *   notesDraft?: string,
 *   onMarkComplete: () => void,
 *   onMarkCompleteWithIssues: () => void,
 *   onCancelJob: () => void,
 *   onResetDriverProgress?: () => void,
 *   resetBusy?: boolean,
 *   reopenAvailable?: boolean,
 *   onReopenSameDriver?: () => void,
 *   onReopenOtherDriver?: () => void,
 *   reopenBusy?: boolean,
 *   onReload?: () => void | Promise<void>,
 *   onNotify?: (msg: string) => void,
 * }} props
 */
export default function JobDispatchControlPanel({
  q,
  vm,
  fin,
  overrides,
  linkedJob = null,
  assignment = null,
  workflow = null,
  statusHistory = [],
  adjustments,
  onAdjustmentsChange,
  adjSum,
  terminal,
  backHref,
  backLabel,
  notesDraft = '',
  onMarkComplete,
  onMarkCompleteWithIssues,
  onCancelJob,
  onResetDriverProgress,
  resetBusy = false,
  reopenAvailable = false,
  onReopenSameDriver,
  onReopenOtherDriver,
  reopenBusy = false,
  onReload,
  onNotify,
}) {
  const badge = dispatchWorkflowBadge(q, linkedJob)
  const customerPayment = resolveCustomerPaymentSummary(q, { adjustmentsGbp: adjSum })
  const ref = String(q.quote_ref || q.id || '—')
  const service = String(q.service || q.service_type || vm?.serviceLabel || '—')
  const volCrew = formatVolumeAndCrew(q)
  const moveDate = q.move_date ? formatDateUK(q.move_date) : '—'
  const arrival = formatMoveArrivalSummary(q, vm?.kvFlat || {})
  const collection = resolveQuoteCollectionAddress(q, linkedJob)
  const delivery = resolveQuoteDeliveryAddress(q, linkedJob)

  const onCompletedList = backHref.includes('/completed-jobs')
  const onAcceptedList = backHref.includes('/active-jobs')
  const accepted = onAcceptedList || onCompletedList
  const editHref = !terminal && q?.id
    ? `${onCompletedList ? '/admin/completed-jobs' : onAcceptedList ? '/admin/active-jobs' : '/admin/available-jobs'}/${q.id}/edit`
    : ''
  const btn =
    'inline-flex h-9 items-center justify-center rounded-lg px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40'
  const btnPrimary = `${btn} bg-emerald-600 text-white hover:bg-emerald-700`
  const btnSecondary = `${btn} border border-slate-200 bg-white text-slate-800 hover:bg-slate-50`
  const btnGhost = `${btn} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`
  const btnDanger = `${btn} border border-red-200 bg-white text-red-700 hover:bg-red-50`
  const menuItem =
    'block w-full rounded-md px-2.5 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40'
  const distanceDisplay = String(vm?.distanceDisplay || '').trim() || '—'
  const crewOnly = (() => {
    const m = String(volCrew || '').match(/(\d+)\s*people/i)
    return m ? `${m[1]} people` : volCrew
  })()
  const volumeOnly = (() => {
    const m = String(volCrew || '').match(/([\d.]+)\s*m³/i)
    return m ? `${m[1]} m³` : '—'
  })()
  const hasDriver = Boolean(
    String(q.assigned_driver_id || '').trim() || String(q.assigned_driver_name || overrides.assignedDriver || '').trim(),
  )

  const primaryActions = (
    <div className="flex flex-wrap items-center gap-1.5">
      {reopenAvailable ? (
        <>
          <button
            type="button"
            disabled={reopenBusy || !q?.assigned_driver_id || !onReopenSameDriver}
            onClick={onReopenSameDriver}
            className={btnPrimary}
          >
            {reopenBusy ? 'Putting back…' : 'Put back with this driver'}
          </button>
          <button
            type="button"
            disabled={reopenBusy || !onReopenOtherDriver}
            onClick={onReopenOtherDriver}
            className={btnSecondary}
          >
            Give to another driver
          </button>
        </>
      ) : null}
      <GenerateJobSheetButton
        quote={q}
        internalNotes={notesDraft}
        className={btnGhost}
        onSuccess={(msg) => onNotify?.(msg)}
        onError={(msg) => onNotify?.(msg)}
      />
      {editHref ? (
        <Link to={editHref} className={btnGhost}>
          Edit booking
        </Link>
      ) : null}
      {!hasDriver && !terminal ? (
        <a href="#job-driver-assignment" className={`${btn} bg-brand-600 text-white hover:bg-brand-700`}>
          Assign driver
        </a>
      ) : null}
      {!accepted ? (
        <SendRemainingBalanceEmailButton
          quote={q}
          className={`${btn} border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100`}
          onSent={(msg) => onNotify?.(msg)}
        />
      ) : (
        <SendRemainingBalanceEmailButton
          quote={q}
          className={`${btn} border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100`}
          onSent={(msg) => onNotify?.(msg)}
        />
      )}
      <details className="relative">
        <summary
          className={`${btnGhost} list-none cursor-pointer [&::-webkit-details-marker]:hidden`}
          aria-label="More job actions"
        >
          ⋯
        </summary>
        <div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
          <p className="px-2.5 pb-1 pt-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Job actions
          </p>
          <button type="button" disabled={terminal} onClick={onMarkComplete} className={menuItem}>
            Complete
          </button>
          <button type="button" disabled={terminal} onClick={onMarkCompleteWithIssues} className={menuItem}>
            Complete with issues
          </button>
          <button type="button" disabled={terminal} onClick={onCancelJob} className={`${menuItem} text-red-700`}>
            Cancel job
          </button>
          <button
            type="button"
            disabled={terminal || resetBusy || !onResetDriverProgress}
            onClick={onResetDriverProgress}
            className={menuItem}
          >
            {resetBusy ? 'Resetting…' : 'Reset driver progress'}
          </button>
        </div>
      </details>
    </div>
  )

  const logistics = [
    { label: 'Move date', value: moveDate },
    { label: 'Time window', value: arrival && arrival !== '—' ? arrival : '—' },
    { label: 'Crew', value: crewOnly },
    { label: 'Volume', value: volumeOnly },
    { label: 'Distance', value: distanceDisplay },
  ]

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
      <div className="border-b border-slate-200 bg-white px-3 py-3 sm:px-5 sm:py-4">
        <Link to={backHref} className="text-xs font-semibold text-slate-500 hover:text-brand-700 hover:underline">
          ← {backLabel}
        </Link>
        <div className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{service}</h1>
            <p className="mt-0.5 font-mono text-[12px] font-semibold text-slate-500">
              {ref}
              {q.full_name ? ` · ${String(q.full_name)}` : ''}
            </p>
            <CustomerIdentitySummary email={q.email} kind={q.customer_kind} />
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <JobStatusBadge label={customerPayment.label} tone={customerPayment.tone} />
              {['paid', 'deposit_paid', 'unpaid', 'pending_payment'].includes(String(badge.label).toLowerCase()) ? null : (
                <JobStatusBadge label={badge.label} tone={badge.tone} />
              )}
              {!hasDriver ? <JobStatusBadge label="Unassigned" tone="amber" /> : null}
            </div>
          </div>
          {primaryActions}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {logistics.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2.5"
            >
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{item.label}</p>
              <p className="mt-0.5 text-sm font-semibold leading-snug text-slate-900">{item.value}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Assignment row */}
      <div id="job-driver-assignment">
        <JobDriverAssignmentPanel
          quote={q}
          linkedJob={linkedJob}
          onApplied={onReload}
          layout="dispatch"
          disabled={terminal}
        />
      </div>

      {/* Map + timeline grid */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_11rem] xl:grid-cols-[minmax(0,1fr)_12.5rem]">
        <div className="min-w-0">
          <JobDispatchRouteMap q={q} job={linkedJob} liveTracking={backHref.includes('/active-jobs')} />

          <div className="grid divide-y border-t border-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0">
            <DispatchStopBlock
              kind="pickup"
              address={collection}
              floor={vm?.pickupFloor}
              lift={vm?.pickupLiftRaw}
              propertyType={vm?.pickupType}
              customerName={q.full_name}
              phone={q.phone}
              scheduled={moveDate !== '—' ? `${moveDate}${arrival && arrival !== '—' ? ` · ${arrival}` : ''}` : arrival}
            />
            <DispatchStopBlock
              kind="delivery"
              address={delivery}
              floor={vm?.deliveryFloor}
              lift={vm?.deliveryLiftRaw}
              propertyType={vm?.deliveryType}
              customerName={q.full_name}
              phone={q.phone}
              scheduled={moveDate !== '—' ? `${moveDate}${arrival && arrival !== '—' ? ` · ${arrival}` : ''}` : arrival}
            />
          </div>
        </div>

        <JobDispatchOpsTimeline
          q={q}
          overrides={overrides}
          linkedJob={linkedJob}
          assignment={assignment}
          workflow={workflow}
          statusHistory={statusHistory}
        />
      </div>

      <JobLocationHistoryPanel
        quote={q}
        linkedJob={linkedJob}
        mapboxToken={String(import.meta.env.VITE_MAPBOX_TOKEN || '').trim()}
      />

      {/* Adjustments — visually separate */}
      <div className="border-t border-amber-200/60 bg-amber-50/30 p-3 sm:p-4" data-job-adjustments>
        <JobAdjustmentsPanel
          adjustments={adjustments}
          onAdjustmentsChange={onAdjustmentsChange}
          fin={fin}
          disabled={terminal}
          onNotify={onNotify}
          embedded
        />
      </div>
    </div>
  )
}

/**
 * @param {{
 *   kind: 'pickup' | 'delivery',
 *   address: string,
 *   floor?: string,
 *   lift?: string,
 *   propertyType?: string,
 *   customerName?: unknown,
 *   phone?: unknown,
 *   scheduled?: string,
 * }} props
 */
function DispatchStopBlock({ kind, address, floor, lift, propertyType, customerName, phone, scheduled }) {
  const isPickup = kind === 'pickup'
  const title = isPickup ? 'Pickup' : 'Delivery'
  const accent = isPickup ? 'text-emerald-800' : 'text-sky-800'
  const access = [propertyType, floor ? `Floor ${floor}` : '', liftReadable(lift)]
    .filter((x) => x && x !== '—')
    .join(' · ')

  return (
    <div className="p-2.5 sm:p-3">
      <p className={`text-[10px] font-bold uppercase tracking-wider ${accent}`}>{title}</p>
      <div className="mt-1">
        <TruncatedAddressText address={address} maxLen={120} className="text-xs font-medium" />
      </div>
      {access ? <p className="mt-0.5 text-[10px] text-slate-600">{access}</p> : null}
      <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        <div>
          <dt className="font-semibold text-slate-500">Customer</dt>
          <dd className="truncate text-slate-900">{String(customerName || '—')}</dd>
        </div>
        <div>
          <dt className="font-semibold text-slate-500">Phone</dt>
          <dd className="truncate text-slate-900">
            {phone ? (
              <a href={`tel:${String(phone).replace(/\s/g, '')}`} className="text-brand-700 hover:underline">
                {String(phone)}
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="font-semibold text-slate-500">Scheduled</dt>
          <dd className="text-slate-800">{scheduled && scheduled !== '—' ? scheduled : '—'}</dd>
        </div>
      </dl>
    </div>
  )
}

import { Link, useNavigate } from 'react-router-dom'
import { formatDateUK } from '../../lib/formatDateDisplay'
import { formatVolumeAndCrew } from '../../lib/quoteJobAdminModel'
import { confirmedJourneyLabel, dispatchWorkflowBadge } from '../../lib/jobDispatchTimeline'
import { resolveQuoteCollectionAddress, resolveQuoteDeliveryAddress } from '../../lib/quoteAddressResolve'
import { resolveAssignedDriverDisplay } from '../../lib/adminJobAcceptedStatus'
import { getFleetDriversCached } from '../../lib/adminFleetDrivers'
import { tipBadgeForQuote } from '../../lib/jobTipBadge'
import JobStatusBadge from './JobStatusBadge'
import JobAcceptedListPayoutSummary from './JobAcceptedListPayoutSummary'
import { JobLocationCell, JOB_PRIMARY_BTN, jobRowOpenProps } from './AdminJobListVisual'

/**
 * @param {{
 *   q: Record<string, unknown>,
 *   job?: Record<string, unknown> | null,
 *   onUpdated?: () => void | Promise<void>,
 * }} props
 */
export default function JobAcceptedListRow({ q, job = null, onUpdated }) {
  const navigate = useNavigate()
  const id = String(q.id || '')
  const href = `/admin/active-jobs/${encodeURIComponent(id)}`
  const ref = String(q.quote_ref || id.slice(0, 8))
  const customer = String(q.full_name || '—')
  const collection = resolveQuoteCollectionAddress(q, job)
  const delivery = resolveQuoteDeliveryAddress(q, job)
  const driverId = q.assigned_driver_id != null ? String(q.assigned_driver_id) : ''
  const driverRec = driverId ? getFleetDriversCached().find((d) => String(d.id) === driverId) ?? null : null
  const driver = resolveAssignedDriverDisplay(q, driverRec)
  const badge = dispatchWorkflowBadge(q, job)
  const journeyLabel = confirmedJourneyLabel(q.operational_status)
  const moveDate = q.move_date ? formatDateUK(q.move_date) : '—'
  const service = String(q.service || q.service_type || '—')
  const volCrew = formatVolumeAndCrew(q)
  const tip = tipBadgeForQuote(q)

  return (
    <tr
      className="group cursor-pointer border-b border-slate-100 bg-white transition hover:bg-[#F8FBFF]"
      {...jobRowOpenProps(navigate, href)}
    >
      <td className="px-3 py-3 align-top">
        <p className="truncate text-[14px] font-bold text-slate-900">{customer}</p>
        <Link to={href} className="block font-mono text-[12px] font-bold text-brand-600 hover:underline">
          {ref}
        </Link>
        <p className="mt-1 truncate text-[11px] text-slate-500">
          {[service, volCrew].filter((part) => part && part !== '—').join(' · ')}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          <JobStatusBadge label={badge.label} tone={badge.tone} />
          {tip ? <JobStatusBadge label={tip.label} tone="emerald" /> : null}
        </div>
        {journeyLabel ? (
          <p className="mt-1 text-[10px] font-semibold leading-snug text-slate-600">{journeyLabel}</p>
        ) : null}
        <div className="mt-2 space-y-1 md:hidden">
          <JobLocationCell address={collection} variant="collection" />
          <JobLocationCell address={delivery} variant="delivery" />
        </div>
        <div className="mt-2 sm:hidden" data-row-stop>
          <JobAcceptedListPayoutSummary q={q} onUpdated={onUpdated} />
        </div>
      </td>
      <td className="hidden px-3 py-3 align-top md:table-cell">
        <JobLocationCell address={collection} variant="collection" />
      </td>
      <td className="hidden px-3 py-3 align-top md:table-cell">
        <JobLocationCell address={delivery} variant="delivery" />
      </td>
      <td className="hidden min-w-[7rem] px-3 py-3 align-top sm:table-cell">
        <p className="text-[12px] font-semibold text-slate-900">{moveDate}</p>
        <p className="mt-0.5 truncate text-[11px] text-slate-500">{volCrew}</p>
      </td>
      <td className="hidden min-w-[8rem] px-3 py-3 align-top lg:table-cell">
        <p className="truncate text-[12px] font-semibold text-slate-900">{driver.name || driver.partner || '—'}</p>
        {driver.phone ? (
          <p className="mt-0.5 truncate text-[11px] text-slate-500" title={driver.phone}>
            {driver.phone}
          </p>
        ) : driver.email ? (
          <p className="mt-0.5 truncate text-[11px] text-slate-500" title={driver.email}>
            {driver.email}
          </p>
        ) : null}
      </td>
      <td className="hidden min-w-[6.5rem] px-3 py-3 text-right align-top sm:table-cell" data-row-stop>
        <JobAcceptedListPayoutSummary q={q} onUpdated={onUpdated} />
      </td>
      <td className="px-3 py-3 text-right align-top">
        <Link to={href} className={`${JOB_PRIMARY_BTN} w-full sm:w-auto`}>
          View job
        </Link>
      </td>
    </tr>
  )
}

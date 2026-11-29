import { Link, useNavigate } from 'react-router-dom'
import { findLinkedJobForQuote } from '../../lib/adminWorkflowFilters'
import { completedJobDisplayFields, formatAdminMoney } from '../../lib/adminTerminalJobsDisplay'
import { MANUAL_PAYOUT_CONFIRMED_LABEL } from '../../lib/jobAcceptedPaymentDisplay'
import { tipBadgeForQuote } from '../../lib/jobTipBadge'
import { resolveQuoteCollectionAddress, resolveQuoteDeliveryAddress } from '../../lib/quoteAddressResolve'
import { formatVolumeAndCrew } from '../../lib/quoteJobAdminModel'
import JobStatusBadge from './JobStatusBadge'
import {
  JOB_PRIMARY_BTN,
  JOB_TABLE_HEAD_ROW,
  JOB_TABLE_SHELL,
  JobLocationCell,
  jobRowOpenProps,
} from './AdminJobListVisual'

const TABLE_HEAD = (
  <thead>
    <tr className={JOB_TABLE_HEAD_ROW}>
      <th className="px-3 py-2.5">Job</th>
      <th className="hidden px-3 py-2.5 md:table-cell">Collection</th>
      <th className="hidden px-3 py-2.5 md:table-cell">Delivery</th>
      <th className="hidden px-3 py-2.5 lg:table-cell">Driver</th>
      <th className="hidden px-3 py-2.5 text-right sm:table-cell">Customer</th>
      <th className="px-3 py-2.5 text-right">Driver pay</th>
      <th className="hidden px-3 py-2.5 xl:table-cell">Completed</th>
      <th className="px-3 py-2.5 text-right">Action</th>
    </tr>
  </thead>
)

/**
 * @param {{
 *   quotes: Record<string, unknown>[],
 *   jobs: Record<string, unknown>[],
 * }} props
 */
function completionTime(quote) {
  const stamp = Date.parse(String(quote?.completed_at || ''))
  return Number.isFinite(stamp) ? stamp : 0
}

export default function CompletedJobsListTable({ quotes, jobs }) {
  const navigate = useNavigate()
  const rows = [...(Array.isArray(quotes) ? quotes : [])].sort(
    (a, b) => completionTime(b) - completionTime(a),
  )

  return (
    <div className={JOB_TABLE_SHELL}>
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-left">
          {TABLE_HEAD}
          <tbody>
            {rows.map((q) => {
              const job = findLinkedJobForQuote(q, jobs)
              const row = completedJobDisplayFields(q, job)
              const href = `/admin/completed-jobs/${encodeURIComponent(String(q.id))}`
              const collection = resolveQuoteCollectionAddress(q, job)
              const delivery = resolveQuoteDeliveryAddress(q, job)
              const service = String(q.service || q.service_type || '—')
              const volCrew = formatVolumeAndCrew(q)
              const tip = tipBadgeForQuote(q)
              return (
                <tr
                  key={String(q.id)}
                  className="cursor-pointer border-b border-slate-100 bg-white hover:bg-[#F8FBFF]"
                  {...jobRowOpenProps(navigate, href)}
                >
                  <td className="px-3 py-3 align-top">
                    <p className="truncate text-[14px] font-bold text-slate-900">{row.customer}</p>
                    <Link
                      to={href}
                      className="block font-mono text-[12px] font-bold text-brand-600 hover:underline"
                    >
                      {row.quoteRef}
                    </Link>
                    <p className="mt-1 truncate text-[11px] text-slate-500">
                      {[service, volCrew].filter((part) => part && part !== '—').join(' · ')}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <JobStatusBadge label="Completed" tone="emerald" />
                      <JobStatusBadge label={row.paymentStatus} tone="slate" />
                      {tip ? <JobStatusBadge label={tip.label} tone="emerald" /> : null}
                    </div>
                    <p className="mt-1.5 text-[11px] leading-snug text-slate-600 xl:hidden">
                      <span className="font-semibold text-slate-500">Completed</span>{' '}
                      <span className="font-semibold tabular-nums text-slate-800">{row.completedAtDisplay}</span>
                    </p>
                    <div className="mt-2 space-y-1 md:hidden">
                      <JobLocationCell address={collection} variant="collection" />
                      <JobLocationCell address={delivery} variant="delivery" />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 lg:hidden">{row.driver}</p>
                  </td>
                  <td className="hidden px-3 py-3 align-top md:table-cell">
                    <JobLocationCell address={collection} variant="collection" />
                  </td>
                  <td className="hidden px-3 py-3 align-top md:table-cell">
                    <JobLocationCell address={delivery} variant="delivery" />
                  </td>
                  <td className="hidden px-3 py-3 align-top text-[12px] font-semibold text-slate-800 lg:table-cell">
                    {row.driver}
                  </td>
                  <td className="hidden px-3 py-3 text-right align-top tabular-nums text-[13px] font-bold text-brand-700 sm:table-cell">
                    {formatAdminMoney(row.customerTotal)}
                  </td>
                  <td className="px-3 py-3 text-right align-top">
                    <p className="tabular-nums text-[14px] font-bold text-violet-900">
                      {formatAdminMoney(row.driverPayout)}
                    </p>
                    {row.manualOverride ? (
                      <span className="mt-0.5 inline-flex rounded bg-violet-100 px-1 py-px text-[9px] font-bold uppercase text-violet-900">
                        {MANUAL_PAYOUT_CONFIRMED_LABEL}
                      </span>
                    ) : null}
                    <p className="mt-1 hidden text-[10px] text-emerald-800 lg:block">
                      Platform {formatAdminMoney(row.platformProfit)}
                    </p>
                  </td>
                  <td className="hidden px-3 py-3 align-top text-[12px] font-semibold tabular-nums text-slate-800 xl:table-cell">
                    {row.completedAtDisplay}
                  </td>
                  <td className="px-3 py-3 text-right align-top">
                    <Link to={href} className={`${JOB_PRIMARY_BTN} w-full sm:w-auto`}>
                      View job
                    </Link>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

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
      {/* Driver stays visible on every viewport — was lg-only, so phones/tablets never saw it in the grid. */}
      <th className="px-3 py-2.5">Driver</th>
      <th className="hidden px-3 py-2.5 text-right md:table-cell">Customer</th>
      <th className="hidden px-3 py-2.5 text-right md:table-cell">Driver pay</th>
      <th className="hidden px-3 py-2.5 lg:table-cell">Completed</th>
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
              const serviceLine = [service, volCrew].filter((part) => part && part !== '—').join(' · ')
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
                    {serviceLine ? <p className="mt-1 truncate text-[11px] text-slate-500">{serviceLine}</p> : null}
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <JobStatusBadge label="Completed" tone="emerald" />
                      <JobStatusBadge label={row.paymentStatus} tone="slate" />
                      {tip ? <JobStatusBadge label={tip.label} tone="emerald" /> : null}
                    </div>

                    {/* Phone layout: nest route, driver, money, completed time under the job cell */}
                    <div className="mt-2 space-y-2 md:hidden">
                      <div className="grid grid-cols-1 gap-1.5 xxs:grid-cols-2">
                        <JobLocationCell address={collection} variant="collection" dense />
                        <JobLocationCell address={delivery} variant="delivery" dense />
                      </div>
                      <p className="text-[12px] font-semibold text-slate-800">
                        Driver <span className="font-bold text-slate-900">{row.driver}</span>
                      </p>
                      <p className="text-[12px] font-semibold tabular-nums text-slate-800">
                        Completed {row.completedAtDisplay}
                      </p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
                        <span>
                          Customer{' '}
                          <span className="font-bold tabular-nums text-brand-700">
                            {formatAdminMoney(row.customerTotal)}
                          </span>
                        </span>
                        <span>
                          Driver pay{' '}
                          <span className="font-bold tabular-nums text-violet-700">
                            {formatAdminMoney(row.driverPayout)}
                          </span>
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="hidden px-3 py-3 align-top md:table-cell">
                    <JobLocationCell address={collection} variant="collection" />
                  </td>
                  <td className="hidden px-3 py-3 align-top md:table-cell">
                    <JobLocationCell address={delivery} variant="delivery" />
                  </td>
                  <td className="px-3 py-3 align-top text-[12px] font-semibold text-slate-800">
                    {row.driver}
                  </td>
                  <td className="hidden px-3 py-3 text-right align-top tabular-nums text-[13px] font-bold text-brand-700 md:table-cell">
                    {formatAdminMoney(row.customerTotal)}
                  </td>
                  <td className="hidden px-3 py-3 text-right align-top md:table-cell">
                    <p className="tabular-nums text-[14px] font-bold text-violet-700">
                      {formatAdminMoney(row.driverPayout)}
                    </p>
                    {row.manualOverride ? (
                      <span className="mt-0.5 inline-flex rounded bg-violet-100 px-1 py-px text-[9px] font-bold uppercase text-violet-900">
                        {MANUAL_PAYOUT_CONFIRMED_LABEL}
                      </span>
                    ) : null}
                    <p className="mt-1 text-[10px] text-emerald-800">
                      Platform {formatAdminMoney(row.platformProfit)}
                    </p>
                  </td>
                  <td className="hidden px-3 py-3 align-top text-[12px] font-semibold tabular-nums text-slate-800 lg:table-cell">
                    {row.completedAtDisplay}
                  </td>
                  <td className="px-3 py-3 text-right align-top">
                    <Link to={href} className={`${JOB_PRIMARY_BTN} w-full min-w-[5.5rem] sm:w-auto`}>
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

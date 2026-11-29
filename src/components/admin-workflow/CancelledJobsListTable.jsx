import { Fragment } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { groupJobsByMoveDate } from '../../lib/adminJobMoveDateGroups'
import { findLinkedJobForQuote } from '../../lib/adminWorkflowFilters'
import { cancelledJobDisplayFields } from '../../lib/adminTerminalJobsDisplay'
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
      <th className="px-3 py-2.5">Cancelled</th>
      <th className="hidden px-3 py-2.5 lg:table-cell">By</th>
      <th className="px-3 py-2.5">Reason</th>
      <th className="px-3 py-2.5 text-right">Action</th>
    </tr>
  </thead>
)

/**
 * @param {{
 *   quotes: Record<string, unknown>[],
 *   jobs: Record<string, unknown>[],
 *   charges?: Array<Record<string, unknown>>,
 * }} props
 */
export default function CancelledJobsListTable({ quotes, jobs, charges = [] }) {
  const navigate = useNavigate()
  const sections = groupJobsByMoveDate(quotes)

  return (
    <div className={JOB_TABLE_SHELL}>
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-left">
          {TABLE_HEAD}
          <tbody>
            {sections.map((section) => (
              <Fragment key={section.key}>
                <tr className="bg-slate-50/90">
                  <td colSpan={8} className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                    {section.label}
                  </td>
                </tr>
                {section.jobs.map((q) => {
                  const job = findLinkedJobForQuote(q, jobs)
                  const row = cancelledJobDisplayFields(q, job, charges)
                  const href = `/admin/available-jobs/${encodeURIComponent(String(q.id))}`
                  const collection = resolveQuoteCollectionAddress(q, job)
                  const delivery = resolveQuoteDeliveryAddress(q, job)
                  const service = String(q.service || q.service_type || '—')
                  const volCrew = formatVolumeAndCrew(q)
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
                        <div className="mt-1.5">
                          <JobStatusBadge label="Cancelled" tone="rose" />
                        </div>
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
                      <td className="px-3 py-3 align-top">
                        <p className="text-[12px] font-semibold tabular-nums text-slate-800">
                          {row.cancelledAtDisplay}
                        </p>
                        {row.chargeSummary && row.chargeSummary !== '—' ? (
                          <p className="mt-1 text-[10px] font-medium leading-snug text-rose-800 xl:hidden">
                            {row.chargeSummary}
                          </p>
                        ) : null}
                      </td>
                      <td className="hidden px-3 py-3 align-top text-[12px] text-slate-700 lg:table-cell">
                        {row.cancelledBy}
                      </td>
                      <td className="max-w-[14rem] px-3 py-3 align-top">
                        <p className="text-[12px] leading-snug text-slate-800">{row.reason}</p>
                        {row.chargeSummary && row.chargeSummary !== '—' ? (
                          <p className="mt-1 hidden text-[10px] font-medium text-rose-800 xl:block">
                            {row.chargeSummary}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-right align-top">
                        <Link to={href} className={`${JOB_PRIMARY_BTN} w-full sm:w-auto`}>
                          View job
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

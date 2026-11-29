import { Fragment } from 'react'
import { groupJobsByMoveDate } from '../../lib/adminJobMoveDateGroups'
import { findLinkedJobForQuote } from '../../lib/adminWorkflowFilters'
import { JOB_TABLE_HEAD_ROW, JOB_TABLE_SHELL } from './AdminJobListVisual'
import JobAcceptedListRow from './JobAcceptedListRow'

const TABLE_HEAD = (
  <thead>
    <tr className={JOB_TABLE_HEAD_ROW}>
      <th className="px-3 py-2.5">Job</th>
      <th className="hidden px-3 py-2.5 md:table-cell">Collection</th>
      <th className="hidden px-3 py-2.5 md:table-cell">Delivery</th>
      <th className="hidden px-3 py-2.5 md:table-cell">Move</th>
      <th className="hidden px-3 py-2.5 lg:table-cell">Driver</th>
      <th className="hidden px-3 py-2.5 text-right md:table-cell">Driver pay</th>
      <th className="px-3 py-2.5 text-right">Action</th>
    </tr>
  </thead>
)

/**
 * @param {{
 *   quotes: Record<string, unknown>[],
 *   jobs: Record<string, unknown>[],
 *   onUpdated?: () => void | Promise<void>,
 * }} props
 */
export default function JobAcceptedListTable({ quotes, jobs, onUpdated }) {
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
                  <td colSpan={7} className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                    {section.label}
                  </td>
                </tr>
                {section.jobs.map((q) => {
                  const job = findLinkedJobForQuote(q, jobs)
                  return <JobAcceptedListRow key={String(q.id)} q={q} job={job} onUpdated={onUpdated} />
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

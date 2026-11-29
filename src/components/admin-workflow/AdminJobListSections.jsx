import { Fragment } from 'react'
import { groupJobsByMoveDate } from '../../lib/adminJobMoveDateGroups'
import { JOB_TABLE_HEAD_ROW, JOB_TABLE_SHELL } from './AdminJobListVisual'

const AVAILABLE_LIST_HEADER = (
  <div
    className={`hidden px-3 py-2.5 lg:grid lg:grid-cols-[minmax(11rem,1.15fr)_minmax(8rem,1fr)_minmax(8rem,1fr)_minmax(7rem,0.85fr)_minmax(7.5rem,0.9fr)_minmax(10rem,0.95fr)] lg:items-center lg:gap-3 ${JOB_TABLE_HEAD_ROW}`}
    aria-hidden
  >
    <span>Job</span>
    <span>Collection</span>
    <span>Delivery</span>
    <span>Move</span>
    <span>Payment</span>
    <span className="text-right">Action</span>
  </div>
)

/**
 * @param {{
 *   jobs: Record<string, unknown>[],
 *   viewMode: 'list' | 'grid',
 *   renderJob: (q: Record<string, unknown>) => import('react').ReactNode,
 *   showListColumnHeader?: boolean,
 * }} props
 */
export default function AdminJobListSections({
  jobs,
  viewMode,
  renderJob,
  showListColumnHeader = true,
}) {
  if (viewMode === 'grid') {
    return (
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {jobs.map((q) => (
          <Fragment key={String(q.id)}>{renderJob(q)}</Fragment>
        ))}
      </ul>
    )
  }

  const sections = groupJobsByMoveDate(jobs)

  return (
    <div className="space-y-6">
      {sections.map((section) => (
        <section key={section.key} className="min-w-0">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">{section.label}</h3>
          <div className={JOB_TABLE_SHELL}>
            {showListColumnHeader ? AVAILABLE_LIST_HEADER : null}
            <ul className="flex min-w-0 flex-col divide-y divide-slate-100">
              {section.jobs.map((q) => (
                <Fragment key={String(q.id)}>{renderJob(q)}</Fragment>
              ))}
            </ul>
          </div>
        </section>
      ))}
    </div>
  )
}

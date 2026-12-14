import { Fragment } from 'react'
import { groupJobsByMoveDate } from '../../lib/adminJobMoveDateGroups'
import { AVAILABLE_JOB_ROW_GRID, JOB_TABLE_HEAD_ROW, JOB_TABLE_SHELL } from './AdminJobListVisual'

const AVAILABLE_LIST_HEADER = (
  <div
    className={`hidden px-3 py-2.5 lg:grid lg:px-4 ${AVAILABLE_JOB_ROW_GRID} ${JOB_TABLE_HEAD_ROW}`}
    aria-hidden
  >
    <span>Job</span>
    <span>Collection</span>
    <span>Delivery</span>
    <span>Move</span>
    <span>Driver</span>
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
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {jobs.map((q) => (
          <Fragment key={String(q.id)}>{renderJob(q)}</Fragment>
        ))}
      </ul>
    )
  }

  const sections = groupJobsByMoveDate(jobs)

  return (
    <div className="space-y-4 sm:space-y-5">
      {sections.map((section) => (
        <section key={section.key} className="min-w-0">
          <h3
            className={`mb-2 px-0.5 text-[11px] font-bold uppercase tracking-wide ${
              section.key === 'today' || section.key === 'tomorrow'
                ? 'text-red-600'
                : section.key === 'next_day'
                  ? 'text-amber-600'
                  : 'text-slate-500'
            }`}
          >
            {section.label}
          </h3>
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

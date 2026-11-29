import { useMemo } from 'react'
import { ACCESS_NOT_PROVIDED, buildAdminJobQuoteDetailsViewModel } from '../../lib/adminJobQuoteDetailsViewModel'
import AvailableJobInventorySection from './AvailableJobInventorySection'
import QuotePhotosAdminSection from './QuotePhotosAdminSection'
import SpecialInstructionBlocks from './SpecialInstructionBlocks'

const ACCESS_ROWS = [
  ['propertyType', 'Property'],
  ['floor', 'Floor'],
  ['lift', 'Lift'],
  ['parking', 'Parking'],
  ['carryDistance', 'Carry'],
  ['stairs', 'Stairs'],
  ['accessNotes', 'Notes'],
  ['specialInstructions', 'Instructions'],
]

function shown(value) {
  const text = String(value ?? '').trim()
  return text && text !== '—' && text !== ACCESS_NOT_PROVIDED ? text : ''
}

/**
 * @param {{
 *   title: string,
 *   tone: 'pickup' | 'delivery',
 *   address: string,
 *   contact: string,
 *   phone: string,
 *   flat: string,
 *   access: Record<string, string>,
 * }} props
 */
function StopCard({ title, tone, address, contact, phone, flat, access }) {
  const pickup = tone === 'pickup'
  const rows = ACCESS_ROWS.map(([key, label]) => ({ label, value: shown(access?.[key]) })).filter((row) => row.value)
  return (
    <article className={`min-w-0 p-3 sm:p-4 ${pickup ? 'bg-emerald-50/20' : 'bg-sky-50/20'}`}>
      <p className={`text-[10px] font-bold uppercase tracking-wide ${pickup ? 'text-emerald-800' : 'text-sky-800'}`}>
        {title}
      </p>
      <p className="mt-1 text-sm font-semibold leading-snug text-slate-900">{address || '—'}</p>
      {contact || phone ? (
        <p className="mt-1 text-xs text-slate-600">
          {[contact, phone].filter((part) => shown(part)).join(' · ') || '—'}
        </p>
      ) : null}
      {shown(flat) ? <p className="mt-1 text-xs text-slate-600">{flat}</p> : null}
      {rows.length ? (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
          {rows.map((row) => (
            <div key={row.label} className={row.label === 'Instructions' ? 'col-span-2 min-w-0' : 'min-w-0'}>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{row.label}</dt>
              <dd className="text-xs font-medium leading-snug text-slate-800">
                {row.label === 'Instructions' ? (
                  <SpecialInstructionBlocks text={row.value} emptyLabel="" />
                ) : (
                  row.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-xs text-slate-400">Access details were not saved.</p>
      )}
    </article>
  )
}

/**
 * @param {{
 *   quote: Record<string, unknown>,
 *   jobId?: string|null,
 *   photoQuoteRef?: string|null,
 *   linkedJob?: Record<string, unknown> | null,
 *   legacyPhotoFileNames?: string[],
 * }} props
 */
export default function AdminJobQuoteDetailsPanel({
  quote: q,
  jobId = null,
  photoQuoteRef = null,
  linkedJob = null,
  legacyPhotoFileNames = [],
}) {
  const vm = useMemo(() => buildAdminJobQuoteDetailsViewModel(q), [q])
  const photoRef =
    photoQuoteRef != null && String(photoQuoteRef).trim()
      ? String(photoQuoteRef).trim()
      : q.quote_ref != null
        ? String(q.quote_ref).trim()
        : ''

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
      <div className="grid divide-y border-slate-100 md:grid-cols-2 md:divide-x md:divide-y-0">
        <StopCard
          title="Collection"
          tone="pickup"
          address={String(q.pickup_address || '')}
          contact={vm.pickupContact}
          phone={vm.pickupContactPhone}
          flat={vm.pickupFlatDetails}
          access={vm.access?.pickup || {}}
        />
        <StopCard
          title="Delivery"
          tone="delivery"
          address={String(q.delivery_address || '')}
          contact={vm.deliveryContact}
          phone={vm.deliveryContactPhone}
          flat={vm.deliveryFlatDetails}
          access={vm.access?.delivery || {}}
        />
      </div>

      <div className="border-t border-slate-100">
        <AvailableJobInventorySection quote={q} compact />
      </div>
      <div className="border-t border-slate-100 p-3 sm:p-4">
        <QuotePhotosAdminSection
          quoteRef={photoRef}
          jobId={jobId}
          quoteRow={q}
          linkedJob={linkedJob}
          legacyPhotoFileNames={legacyPhotoFileNames}
        />
      </div>
    </section>
  )
}

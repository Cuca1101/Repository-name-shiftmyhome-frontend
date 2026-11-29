import { useCallback, useEffect, useMemo, useState } from 'react'
import JobPhotoThumbGrid, { jobPhotoFilterCounts } from '../job-photos/JobPhotoThumbGrid'
import {
  attachSignedUrlsToJobPhotos,
  fetchJobPhotosForAdminLookup,
} from '../../lib/data/jobPhotosRepository'
import { isSupabaseConfigured } from '../../lib/supabase'

const cardShell =
  'overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]'

/**
 * @param {{
 *   quoteRef?: string|null,
 *   jobId?: string|null,
 *   quoteRow?: Record<string, unknown>|null,
 *   linkedJob?: Record<string, unknown>|null,
 *   legacyPhotoFileNames?: string[],
 * }} props
 */
export default function QuotePhotosAdminSection({
  quoteRef,
  jobId,
  quoteRow = null,
  linkedJob = null,
  legacyPhotoFileNames = [],
}) {
  const [photos, setPhotos] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [fetchDebug, setFetchDebug] = useState(null)
  const [filter, setFilter] = useState('all')
  const [reloadToken, setReloadToken] = useState(0)

  const legacyNames = Array.isArray(legacyPhotoFileNames)
    ? legacyPhotoFileNames.map((n) => String(n).trim()).filter(Boolean)
    : []

  const lookupKey = [
    quoteRow?.id ?? '',
    quoteRef ?? '',
    jobId ?? '',
    linkedJob?.id ?? '',
    reloadToken,
  ].join('|')

  const loadPhotos = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setPhotos([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const { rows, debug } = await fetchJobPhotosForAdminLookup({
        quoteRef,
        jobId,
        quoteRow,
        linkedJob,
      })
      const withUrls = await attachSignedUrlsToJobPhotos(rows)
      const signedOk = withUrls.filter((p) => p.signedUrl).length
      const signedFailed = withUrls.filter((p) => p.storage_path && !p.signedUrl).length
      setFetchDebug({
        ...debug,
        signed_url_ok: signedOk,
        signed_url_failed: signedFailed,
      })
      setPhotos(withUrls)
    } catch (err) {
      setError(err?.message || 'Could not load photos.')
      setPhotos([])
      setFetchDebug({
        quote_id: quoteRow?.id ?? null,
        quote_ref: quoteRef ?? quoteRow?.quote_ref ?? null,
        job_id: jobId ?? linkedJob?.id ?? null,
        empty_reason: err?.message || 'Fetch failed',
      })
    } finally {
      setLoading(false)
    }
  }, [quoteRef, jobId, quoteRow, linkedJob])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (cancelled) return
      await loadPhotos()
    })()
    return () => {
      cancelled = true
    }
  }, [lookupKey, loadPhotos])

  const counts = useMemo(() => jobPhotoFilterCounts(photos), [photos])

  const retryPhoto = useCallback(
    async (photo) => {
      if (!photo?.storage_path) {
        setReloadToken((n) => n + 1)
        return
      }
      try {
        const [refreshed] = await attachSignedUrlsToJobPhotos([photo])
        setPhotos((prev) =>
          prev.map((p) =>
            String(p.id || p.storage_path) === String(photo.id || photo.storage_path)
              ? { ...p, ...refreshed }
              : p,
          ),
        )
      } catch {
        setReloadToken((n) => n + 1)
      }
    },
    [],
  )

  if (!isSupabaseConfigured) return null

  if (loading) {
    return (
      <section className={cardShell}>
        <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
          <h3 className="text-sm font-bold text-slate-900">Photos & signatures</h3>
          <p className="mt-0.5 text-sm text-slate-600">Loading…</p>
        </div>
      </section>
    )
  }

  if (error) {
    return (
      <section className={cardShell}>
        <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
          <h3 className="text-sm font-bold text-slate-900">Photos & signatures</h3>
        </div>
        <p className="p-4 text-sm text-amber-800 sm:p-5">{error}</p>
      </section>
    )
  }

  const devEmptyHint =
    import.meta.env.DEV && fetchDebug?.empty_reason ? String(fetchDebug.empty_reason) : null

  if (!photos.length) {
    return (
      <section className={cardShell}>
        <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
          <h3 className="text-sm font-bold text-slate-900">Photos & signatures</h3>
          <p className="mt-0.5 text-sm text-slate-600">Customer & job images</p>
        </div>
        {legacyNames.length > 0 ? (
          <p className="p-4 text-sm text-amber-900 sm:p-5">
            Photos were selected by customer ({legacyNames.length} file
            {legacyNames.length === 1 ? '' : 's'}: {legacyNames.join(', ')}), but no image records were found in{' '}
            <span className="font-mono text-xs">job_photos</span> or the{' '}
            <span className="font-mono text-xs">quote-photos</span> bucket for this job&apos;s quote reference.
          </p>
        ) : (
          <p className="p-4 text-sm text-slate-500 sm:p-5">No photos uploaded for this job.</p>
        )}
        {devEmptyHint ? (
          <p className="border-t border-amber-100 bg-amber-50/90 px-4 py-3 font-mono text-[11px] leading-relaxed text-amber-950 sm:px-5">
            <span className="font-semibold">[dev] Photo lookup:</span> {devEmptyHint}
            {fetchDebug?.via ? ` · via ${fetchDebug.via}` : ''}
          </p>
        ) : null}
      </section>
    )
  }

  const chips = [
    { key: 'all', label: `All ${counts.all}` },
    { key: 'collection', label: `Collection ${counts.collection}` },
    { key: 'delivery', label: `Delivery ${counts.delivery}` },
    { key: 'other', label: `Other ${counts.other}` },
  ]

  return (
    <section className={cardShell}>
      <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-sm font-bold text-slate-900">Photos & signatures</h3>
          <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
            {photos.length} file{photos.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                filter === chip.key
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
              }`}
              onClick={() => setFilter(chip.key)}
            >
              {chip.label}
            </button>
          ))}
          <button
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
            aria-label="Refresh photos"
            onClick={() => setReloadToken((n) => n + 1)}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path
                fillRule="evenodd"
                d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.237a1 1 0 011.15.795A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.795-1.15z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>
      </div>
      <div className="p-4 sm:p-5">
        <JobPhotoThumbGrid photos={photos} filter={filter} onRetryPhoto={retryPhoto} />
      </div>
    </section>
  )
}

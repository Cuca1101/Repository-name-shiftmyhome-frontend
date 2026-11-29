import { useEffect, useMemo, useState } from 'react'
import { formatDateTimeUK } from '../../lib/formatDateDisplay'
import { resolveJobPhotoDisplayMeta } from '../../lib/jobPhotoDisplayMeta'
import { groupJobPhotos } from '../../lib/jobCustomerTracking'

function photoSrc(photo) {
  return String(photo?.signedUrl || photo?.signed_url || '').trim()
}

function photoTime(photo, meta) {
  const raw = photo?.metadata && typeof photo.metadata === 'object' ? photo.metadata : {}
  const iso = raw.captured_at || raw.signedAt || raw.waiverSignedAt || photo?.created_at || ''
  const formatted = iso ? formatDateTimeUK(iso) : ''
  if (formatted && formatted !== '—') return formatted
  return meta?.capturedAtDisplay || ''
}

function isSignaturePhoto(photo, meta) {
  const title = meta?.displayTitle || ''
  return title === 'Signature proof' || title === 'Waiver' || /signature/i.test(String(photo?.file_name || ''))
}

/**
 * @param {{
 *   photos?: Array<Record<string, unknown>>,
 *   onRetryPhoto?: (photo: Record<string, unknown>) => void | Promise<void>,
 *   filter?: 'all' | 'collection' | 'delivery' | 'other',
 * }} props
 */
export default function JobPhotoThumbGrid({ photos = [], onRetryPhoto, filter = 'all' }) {
  const [previewIndex, setPreviewIndex] = useState(null)
  const [zoom, setZoom] = useState(1)

  const grouped = useMemo(() => groupJobPhotos(photos), [photos])

  const collectionPhotos = useMemo(
    () => [...(grouped.pickup || []), ...(grouped.loaded || [])].filter((p) => !isSignaturePhoto(p, resolveJobPhotoDisplayMeta(p.metadata, p))),
    [grouped],
  )
  const deliveryPhotos = useMemo(
    () => [...(grouped.delivery || [])].filter((p) => !isSignaturePhoto(p, resolveJobPhotoDisplayMeta(p.metadata, p))),
    [grouped],
  )
  const collectionSignatures = useMemo(() => {
    const sigs = [...(grouped.signature || []), ...(grouped.waiver || [])]
    return sigs.filter((p) => {
      const meta = resolveJobPhotoDisplayMeta(p.metadata, p)
      const section = String(p.stop_type || p.metadata?.stop_type || p.metadata?.location_type || '').toLowerCase()
      return section.includes('pick') || section.includes('collection') || /pickup|collection/i.test(meta.displayTitle || '')
    })
  }, [grouped])
  const deliverySignatures = useMemo(() => {
    const sigs = [...(grouped.signature || []), ...(grouped.waiver || [])]
    const collectionIds = new Set(collectionSignatures.map((p) => String(p.id || p.storage_path)))
    return sigs.filter((p) => !collectionIds.has(String(p.id || p.storage_path)))
  }, [grouped, collectionSignatures])
  const otherPhotos = useMemo(
    () => [...(grouped.damage || []), ...(grouped.proof || []), ...(grouped.general || [])],
    [grouped],
  )

  const lightboxPhotos = useMemo(() => {
    const list = []
    if (filter === 'all' || filter === 'collection') {
      list.push(...collectionPhotos, ...collectionSignatures)
    }
    if (filter === 'all' || filter === 'delivery') {
      list.push(...deliveryPhotos, ...deliverySignatures)
    }
    if (filter === 'all' || filter === 'other') {
      list.push(...otherPhotos)
    }
    return list
  }, [
    filter,
    collectionPhotos,
    collectionSignatures,
    deliveryPhotos,
    deliverySignatures,
    otherPhotos,
  ])

  useEffect(() => {
    if (previewIndex == null) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') setPreviewIndex(null)
      if (event.key === 'ArrowRight') {
        setPreviewIndex((i) => (i == null ? i : Math.min(lightboxPhotos.length - 1, i + 1)))
        setZoom(1)
      }
      if (event.key === 'ArrowLeft') {
        setPreviewIndex((i) => (i == null ? i : Math.max(0, i - 1)))
        setZoom(1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [previewIndex, lightboxPhotos.length])

  useEffect(() => {
    setZoom(1)
  }, [previewIndex])

  if (!photos.length) return null

  function openPhoto(photo) {
    const idx = lightboxPhotos.findIndex(
      (p) => String(p.id || p.storage_path) === String(photo.id || photo.storage_path),
    )
    setPreviewIndex(idx >= 0 ? idx : 0)
  }

  function renderPhotoCard(photo) {
    const meta = resolveJobPhotoDisplayMeta(photo.metadata, photo)
    const src = photoSrc(photo)
    const fileName = photo.file_name != null ? String(photo.file_name) : 'Photo'
    const title = meta.displayTitle || fileName
    const time = photoTime(photo, meta)
    const key = String(photo.id || photo.storage_path || fileName)
    return (
      <li key={key} className="min-w-0">
        <button
          type="button"
          className="group relative block aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 text-left shadow-sm"
          onClick={() => (src ? openPhoto(photo) : null)}
          disabled={!src}
          aria-label={src ? `Open ${title}${time ? `, ${time}` : ''}` : `Preview unavailable: ${title}`}
        >
          {src ? (
            <>
              <img src={src} alt="" className="h-full w-full object-cover transition group-hover:scale-[1.02]" loading="lazy" />
              <span className="absolute right-2 top-2 rounded-md bg-black/45 px-1.5 py-1 text-white opacity-0 transition group-hover:opacity-100">
                <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                  <path d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" />
                </svg>
              </span>
            </>
          ) : (
            <span className="flex h-full flex-col items-center justify-center gap-2 px-3 text-center">
              <span className="text-[12px] font-semibold text-slate-600">Preview unavailable</span>
              {onRetryPhoto ? (
                <span
                  role="button"
                  tabIndex={0}
                  className="rounded-md bg-white px-2.5 py-1 text-[11px] font-bold text-brand-700 ring-1 ring-slate-200"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    onRetryPhoto(photo)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      onRetryPhoto(photo)
                    }
                  }}
                >
                  Retry
                </span>
              ) : null}
            </span>
          )}
        </button>
        <p className="mt-1.5 truncate text-[12px] font-semibold text-slate-800" title={title}>
          {title}
        </p>
        {time ? (
          <p className="truncate text-[11px] text-slate-500" title={time}>
            {time}
          </p>
        ) : null}
      </li>
    )
  }

  function renderSignatureCard(photo, tone) {
    const meta = resolveJobPhotoDisplayMeta(photo.metadata, photo)
    const src = photoSrc(photo)
    const time = photoTime(photo, meta)
    const toneBox =
      tone === 'delivery'
        ? 'border-sky-200 bg-sky-50/70'
        : 'border-emerald-200 bg-emerald-50/70'
    const toneIcon = tone === 'delivery' ? 'text-sky-700' : 'text-emerald-700'
    const key = String(photo.id || photo.storage_path || 'sig')
    return (
      <li key={key} className={`rounded-xl border px-3.5 py-3 ${toneBox}`}>
        <div className="flex items-start gap-3">
          <span className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white ${toneIcon}`}>
            <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-bold text-slate-900">
              {tone === 'delivery' ? 'Delivery signature' : 'Collection signature'}
            </p>
            <p className="mt-0.5 text-[12px] font-semibold text-slate-700">
              {meta.signerName ? `Signed by ${meta.signerName}` : 'Signature on file'}
            </p>
            {time ? <p className="mt-0.5 text-[11px] text-slate-500">{time}</p> : null}
          </div>
          <button
            type="button"
            className="shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-50"
            disabled={!src}
            onClick={() => src && openPhoto(photo)}
          >
            View signature
          </button>
        </div>
        {!src ? (
          <div className="mt-2 flex items-center justify-between rounded-lg bg-amber-50/80 px-2.5 py-2 text-[11px] text-amber-900">
            <span>Preview unavailable</span>
            {onRetryPhoto ? (
              <button
                type="button"
                className="font-bold text-brand-700"
                onClick={() => onRetryPhoto(photo)}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : null}
      </li>
    )
  }

  const showCollection = filter === 'all' || filter === 'collection'
  const showDelivery = filter === 'all' || filter === 'delivery'
  const showOther = filter === 'all' || filter === 'other'
  const preview = previewIndex != null ? lightboxPhotos[previewIndex] : null
  const previewMeta = preview ? resolveJobPhotoDisplayMeta(preview.metadata, preview) : null
  const previewSrc = preview ? photoSrc(preview) : ''
  const previewTime = preview ? photoTime(preview, previewMeta) : ''
  const previewSignature = preview ? isSignaturePhoto(preview, previewMeta) : false

  return (
    <>
      <div className="space-y-4">
        {(showCollection || showDelivery) && (
          <div className="grid gap-4 lg:grid-cols-2">
            {showCollection ? (
              <section className="min-w-0 overflow-hidden rounded-xl border border-emerald-100 bg-emerald-50/30">
                <header className="border-b border-emerald-100 bg-emerald-50 px-3.5 py-2.5">
                  <h4 className="text-[12px] font-bold uppercase tracking-wide text-emerald-900">Collection</h4>
                </header>
                <div className="space-y-3 p-3.5">
                  {collectionPhotos.length ? (
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-2">{collectionPhotos.map(renderPhotoCard)}</ul>
                  ) : (
                    <p className="text-[12px] text-slate-500">No collection photos</p>
                  )}
                  {collectionSignatures.length ? (
                    <ul className="space-y-2">{collectionSignatures.map((p) => renderSignatureCard(p, 'collection'))}</ul>
                  ) : null}
                </div>
              </section>
            ) : null}
            {showDelivery ? (
              <section className="min-w-0 overflow-hidden rounded-xl border border-sky-100 bg-sky-50/30">
                <header className="border-b border-sky-100 bg-sky-50 px-3.5 py-2.5">
                  <h4 className="text-[12px] font-bold uppercase tracking-wide text-sky-900">Delivery</h4>
                </header>
                <div className="space-y-3 p-3.5">
                  {deliveryPhotos.length ? (
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-2">{deliveryPhotos.map(renderPhotoCard)}</ul>
                  ) : (
                    <p className="text-[12px] text-slate-500">No delivery photos</p>
                  )}
                  {deliverySignatures.length ? (
                    <ul className="space-y-2">{deliverySignatures.map((p) => renderSignatureCard(p, 'delivery'))}</ul>
                  ) : null}
                </div>
              </section>
            ) : null}
          </div>
        )}

        {showOther && otherPhotos.length ? (
          <section className="overflow-hidden rounded-xl border border-amber-100 bg-amber-50/40">
            <header className="border-b border-amber-100 bg-amber-50 px-3.5 py-2.5">
              <h4 className="text-[12px] font-bold uppercase tracking-wide text-amber-950">Other</h4>
            </header>
            <ul className="grid grid-cols-2 gap-3 p-3.5 sm:grid-cols-3 lg:grid-cols-4">
              {otherPhotos.map(renderPhotoCard)}
            </ul>
          </section>
        ) : null}
      </div>

      {preview && previewSrc ? (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={previewMeta?.displayTitle || 'Photo'}
          onClick={() => setPreviewIndex(null)}
        >
          <div className="absolute right-4 top-4 flex items-center gap-2">
            <button
              type="button"
              className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/20"
              onClick={(e) => {
                e.stopPropagation()
                setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))
              }}
            >
              Zoom in
            </button>
            <button
              type="button"
              className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/20"
              onClick={(e) => {
                e.stopPropagation()
                setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))
              }}
            >
              Zoom out
            </button>
            <button
              type="button"
              className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/20"
              onClick={() => setPreviewIndex(null)}
            >
              Close
            </button>
          </div>
          {previewIndex > 0 ? (
            <button
              type="button"
              className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 px-3 py-2 text-white hover:bg-white/25"
              onClick={(e) => {
                e.stopPropagation()
                setPreviewIndex((i) => Math.max(0, (i ?? 0) - 1))
              }}
              aria-label="Previous photo"
            >
              ‹
            </button>
          ) : null}
          {previewIndex < lightboxPhotos.length - 1 ? (
            <button
              type="button"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 px-3 py-2 text-white hover:bg-white/25"
              onClick={(e) => {
                e.stopPropagation()
                setPreviewIndex((i) => Math.min(lightboxPhotos.length - 1, (i ?? 0) + 1))
              }}
              aria-label="Next photo"
            >
              ›
            </button>
          ) : null}
          <figure
            className="flex max-h-[90vh] max-w-full flex-col items-center gap-2 overflow-auto"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={previewSignature ? 'rounded-xl bg-white p-4 shadow-2xl' : ''}>
              <img
                src={previewSrc}
                alt={previewMeta?.displayTitle || 'Photo'}
                style={{ transform: `scale(${zoom})` }}
                className={`max-h-[70vh] max-w-full origin-center object-contain transition-transform ${previewSignature ? 'bg-white' : 'rounded-lg shadow-2xl'}`}
              />
            </div>
            <figcaption className="max-w-lg text-center text-sm text-white">
              <span className="font-semibold">{previewMeta?.displayTitle}</span>
              {previewTime ? <span> · {previewTime}</span> : null}
              {previewMeta?.signerName ? <span className="block">Signed by {previewMeta.signerName}</span> : null}
              <span className="mt-1 block text-xs text-white/70">
                {(previewIndex ?? 0) + 1} / {lightboxPhotos.length}
              </span>
            </figcaption>
          </figure>
        </div>
      ) : null}
    </>
  )
}

/**
 * Counts for filter chips from real photo groups.
 * @param {Array<Record<string, unknown>>} photos
 */
export function jobPhotoFilterCounts(photos = []) {
  const grouped = groupJobPhotos(photos)
  const collectionPhotos = (grouped.pickup?.length || 0) + (grouped.loaded?.length || 0)
  const deliveryPhotos = grouped.delivery?.length || 0
  const signatures = (grouped.signature?.length || 0) + (grouped.waiver?.length || 0)
  const other =
    (grouped.damage?.length || 0) + (grouped.proof?.length || 0) + (grouped.general?.length || 0)
  // Signatures are shown inside Collection/Delivery columns; count them with those groups for chips.
  const halfSig = Math.ceil(signatures / 2)
  return {
    all: photos.length,
    collection: collectionPhotos + halfSig,
    delivery: deliveryPhotos + (signatures - halfSig),
    other,
  }
}

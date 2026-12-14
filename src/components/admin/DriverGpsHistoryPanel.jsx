import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchDriverLocationHistoryForDriver } from '../../lib/data/driverLocationHistoryRepository'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import {
  analyzeRouteDeviation,
  buildGpsPointsCsv,
  buildGpsPointsGeoJson,
  downloadTextFile,
  filterGpsPointsByHistoryWindow,
  filterGpsPointsByStage,
  formatExportRangeSlug,
  fromDatetimeLocalValue,
  orderGpsPointsByTime,
  resolveJobGpsHistoryWindow,
  resolveGpsStageBounds,
  toDatetimeLocalValue,
} from '../../lib/jobLocationAnalytics'
import { resolveQuoteCollectionAddress, resolveQuoteDeliveryAddress } from '../../lib/quoteAddressResolve'
import { geocodeAddressCached } from '../../lib/operationsMapGeocodeCache'
import JobGpsHistoryMap from '../admin-workflow/JobGpsHistoryMap'
import GpsExportRangeControls from '../admin-workflow/GpsExportRangeControls'

/**
 * Cross-job GPS history for one driver (all bookings, time-ordered).
 * Reuses JobGpsHistoryMap + export helpers. Does not replace per-job history.
 *
 * @param {{
 *   driverId: string,
 *   driverName?: string,
 *   mapboxToken?: string,
 * }} props
 */
export default function DriverGpsHistoryPanel({
  driverId,
  driverName = '',
  mapboxToken = '',
}) {
  const did = String(driverId || '').trim()
  const token = String(mapboxToken || import.meta.env.VITE_MAPBOX_TOKEN || '').trim()
  const [points, setPoints] = useState([])
  const [quoteLabels, setQuoteLabels] = useState(/** @type {Record<string, string>} */ ({}))
  const [quoteRows, setQuoteRows] = useState(/** @type {Record<string, Record<string, unknown>>} */ ({}))
  const [statusByQuote, setStatusByQuote] = useState(
    /** @type {Record<string, Array<Record<string, unknown>>>} */ ({}),
  )
  const [loading, setLoading] = useState(false)
  const [bookingFilter, setBookingFilter] = useState('all')
  const [stageFilter, setStageFilter] = useState(/** @type {'all' | 'collection' | 'delivery' | 'pre_job'} */ ('all'))
  const [coords, setCoords] = useState({ pickup: null, delivery: null })
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [exportStartLocal, setExportStartLocal] = useState('')
  const [exportEndLocal, setExportEndLocal] = useState('')
  const playRef = useRef(null)

  const load = useCallback(async () => {
    if (!did) return
    setLoading(true)
    try {
      const rows = await fetchDriverLocationHistoryForDriver(did, '', { limit: 8000 })
      const ordered = orderGpsPointsByTime(rows)
      setPoints(ordered)
      setSelectedIndex(Math.max(ordered.length - 1, 0))
      setPlaying(false)
      setBookingFilter('all')
      setStageFilter('all')

      const quoteIds = [...new Set(ordered.map((p) => p.quote_id).filter(Boolean))]
      if (!quoteIds.length || !isSupabaseConfigured || !supabase) {
        setQuoteLabels({})
        setQuoteRows({})
        setStatusByQuote({})
        return
      }

      const [{ data: quotes }, { data: history }] = await Promise.all([
        supabase.from('quotes').select('id, quote_ref, pickup_address, delivery_address, pickup_lat, pickup_lng, delivery_lat, delivery_lng, full_name').in('id', quoteIds),
        supabase
          .from('job_status_history')
          .select('quote_id, status, occurred_at, created_at, stop_type, source, corrects_event_id')
          .in('quote_id', quoteIds)
          .order('occurred_at', { ascending: true })
          .limit(5000),
      ])

      /** @type {Record<string, string>} */
      const labels = {}
      /** @type {Record<string, Record<string, unknown>>} */
      const byId = {}
      for (const q of quotes || []) {
        const id = String(q.id)
        byId[id] = q
        labels[id] = String(q.quote_ref || id).slice(0, 16)
      }
      setQuoteLabels(labels)
      setQuoteRows(byId)

      /** @type {Record<string, Array<Record<string, unknown>>>} */
      const hist = {}
      for (const row of history || []) {
        const qid = String(row.quote_id || '')
        if (!qid) continue
        if (!hist[qid]) hist[qid] = []
        hist[qid].push(row)
      }
      setStatusByQuote(hist)
    } finally {
      setLoading(false)
    }
  }, [did])

  useEffect(() => {
    void load()
  }, [load])

  const bookingIds = useMemo(() => {
    const ids = [...new Set(points.map((p) => p.quote_id).filter(Boolean))]
    return ids.sort((a, b) => String(quoteLabels[a] || a).localeCompare(String(quoteLabels[b] || b)))
  }, [points, quoteLabels])

  const bookingScoped = useMemo(() => {
    if (bookingFilter === 'all') return points
    return points.filter((p) => p.quote_id === bookingFilter)
  }, [points, bookingFilter])

  const stageBounds = useMemo(() => {
    if (bookingFilter === 'all') return resolveGpsStageBounds([])
    return resolveGpsStageBounds(statusByQuote[bookingFilter] || [])
  }, [bookingFilter, statusByQuote])

  const filteredPoints = useMemo(() => {
    if (bookingFilter === 'all' || stageFilter === 'all') {
      return orderGpsPointsByTime(bookingScoped)
    }
    return filterGpsPointsByStage(bookingScoped, stageFilter, stageBounds)
  }, [bookingScoped, bookingFilter, stageFilter, stageBounds])

  const defaultExportWindow = useMemo(() => {
    if (bookingFilter !== 'all' && quoteRows[bookingFilter]) {
      return resolveJobGpsHistoryWindow(quoteRows[bookingFilter], statusByQuote[bookingFilter] || [])
    }
    const ordered = orderGpsPointsByTime(bookingScoped)
    return {
      startIso: ordered[0]?.recorded_at || null,
      endIso: ordered.length ? ordered[ordered.length - 1].recorded_at : null,
    }
  }, [bookingFilter, quoteRows, statusByQuote, bookingScoped])

  useEffect(() => {
    setExportStartLocal(toDatetimeLocalValue(defaultExportWindow.startIso))
    setExportEndLocal(toDatetimeLocalValue(defaultExportWindow.endIso))
  }, [defaultExportWindow.startIso, defaultExportWindow.endIso, bookingFilter, stageFilter])

  const exportRangeIso = useMemo(() => {
    const startIso = fromDatetimeLocalValue(exportStartLocal) || defaultExportWindow.startIso
    const endIso = fromDatetimeLocalValue(exportEndLocal) || defaultExportWindow.endIso
    return { startIso, endIso }
  }, [exportStartLocal, exportEndLocal, defaultExportWindow.startIso, defaultExportWindow.endIso])

  const exportPoints = useMemo(
    () => filterGpsPointsByHistoryWindow(filteredPoints, exportRangeIso),
    [filteredPoints, exportRangeIso],
  )

  useEffect(() => {
    setSelectedIndex(Math.max(filteredPoints.length - 1, 0))
    setPlaying(false)
  }, [bookingFilter, stageFilter, filteredPoints.length])

  useEffect(() => {
    if (!token || bookingFilter === 'all') {
      setCoords({ pickup: null, delivery: null })
      return undefined
    }
    const quote = quoteRows[bookingFilter]
    if (!quote) {
      setCoords({ pickup: null, delivery: null })
      return undefined
    }
    let cancelled = false
    void (async () => {
      const puAddr = resolveQuoteCollectionAddress(quote, null)
      const dlAddr = resolveQuoteDeliveryAddress(quote, null)
      const pickup =
        puAddr && puAddr !== '—' ? await geocodeAddressCached(puAddr, token) : null
      const delivery =
        dlAddr && dlAddr !== '—' ? await geocodeAddressCached(dlAddr, token) : null
      if (!cancelled) setCoords({ pickup, delivery })
    })()
    return () => {
      cancelled = true
    }
  }, [token, bookingFilter, quoteRows])

  const deviation = useMemo(
    () => analyzeRouteDeviation(filteredPoints, coords.pickup, coords.delivery),
    [filteredPoints, coords.pickup, coords.delivery],
  )

  const exportOpts = {
    driverName,
    exportRangeStart: exportRangeIso.startIso,
    exportRangeEnd: exportRangeIso.endIso,
  }
  const exportBase = `gps-driver-${String(driverName || did || 'driver').replace(/[^\w-]+/g, '_')}-${formatExportRangeSlug(exportRangeIso.startIso, exportRangeIso.endIso)}`

  useEffect(() => {
    if (!playing || filteredPoints.length < 2) return undefined
    playRef.current = window.setInterval(() => {
      setSelectedIndex((i) => {
        if (i >= filteredPoints.length - 1) {
          setPlaying(false)
          return i
        }
        return i + 1
      })
    }, 450)
    return () => {
      if (playRef.current) window.clearInterval(playRef.current)
    }
  }, [playing, filteredPoints.length])

  function handleDownloadCsv() {
    if (!exportPoints.length) return
    downloadTextFile(
      `${exportBase}.csv`,
      buildGpsPointsCsv(exportPoints, exportOpts),
      'text/csv;charset=utf-8',
    )
  }

  function handleDownloadGeoJson() {
    if (!exportPoints.length) return
    downloadTextFile(
      `${exportBase}.geojson`,
      `${JSON.stringify(buildGpsPointsGeoJson(exportPoints, exportOpts), null, 2)}\n`,
      'application/geo+json;charset=utf-8',
    )
  }

  function resetExportRange() {
    setExportStartLocal(toDatetimeLocalValue(defaultExportWindow.startIso))
    setExportEndLocal(toDatetimeLocalValue(defaultExportWindow.endIso))
  }

  if (!did) return null

  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Driver GPS history (all jobs)
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            Aggregated trail for {driverName || 'this driver'} across every booking with GPS points —
            first job through today.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={!exportPoints.length}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Download CSV
          </button>
          <button
            type="button"
            onClick={handleDownloadGeoJson}
            disabled={!exportPoints.length}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Download GeoJSON
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      {loading && points.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Loading driver GPS history…</p>
      ) : null}

      {!loading && points.length === 0 ? (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No GPS points recorded for this driver yet.
        </p>
      ) : null}

      {points.length > 0 ? (
        <>
          <GpsExportRangeControls
            startValue={exportStartLocal}
            endValue={exportEndLocal}
            onStartChange={setExportStartLocal}
            onEndChange={setExportEndLocal}
            onReset={resetExportRange}
            hint={`Export downloads ${exportPoints.length} point${exportPoints.length === 1 ? '' : 's'} in the selected range. Filename includes the range.`}
          />

          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Booking filter">
            <button
              type="button"
              role="tab"
              aria-selected={bookingFilter === 'all'}
              onClick={() => setBookingFilter('all')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                bookingFilter === 'all'
                  ? 'bg-brand-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              All bookings ({points.length})
            </button>
            {bookingIds.map((qid) => {
              const count = points.filter((p) => p.quote_id === qid).length
              return (
                <button
                  key={qid}
                  type="button"
                  role="tab"
                  aria-selected={bookingFilter === qid}
                  onClick={() => setBookingFilter(qid)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                    bookingFilter === qid
                      ? 'bg-brand-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                  title={qid}
                >
                  {quoteLabels[qid] || qid.slice(0, 8)} ({count})
                </button>
              )
            })}
          </div>

          {bookingFilter !== 'all' ? (
            <div className="mt-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Stage filter">
              {[
                { id: 'all', label: 'All stages' },
                { id: 'pre_job', label: 'Pre-job' },
                { id: 'collection', label: 'Collection' },
                { id: 'delivery', label: 'Delivery' },
              ].map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  role="tab"
                  aria-selected={stageFilter === btn.id}
                  onClick={() => setStageFilter(/** @type {typeof stageFilter} */ (btn.id))}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                    stageFilter === btn.id
                      ? 'bg-violet-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[10px] text-slate-500">
              Stage filters apply when a single booking is selected. All bookings shows the full
              cross-job GPS track in time order.
            </p>
          )}

          <div className="mt-3 min-h-[280px]">
            <JobGpsHistoryMap
              token={token}
              pickup={coords.pickup}
              delivery={coords.delivery}
              points={filteredPoints}
              selectedIndex={selectedIndex}
              onSelectIndex={setSelectedIndex}
              cursorIndex={selectedIndex}
              playing={playing}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (playing) {
                  setPlaying(false)
                  return
                }
                setSelectedIndex(0)
                setPlaying(true)
              }}
              disabled={filteredPoints.length < 2}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(filteredPoints.length - 1, 0)}
              value={Math.min(selectedIndex, Math.max(filteredPoints.length - 1, 0))}
              onChange={(e) => {
                setPlaying(false)
                setSelectedIndex(Number(e.target.value))
              }}
              className="min-w-[10rem] flex-1"
              aria-label="Driver GPS time cursor"
              disabled={filteredPoints.length < 2}
            />
            <span className="tabular-nums text-[11px] text-slate-600">
              {filteredPoints.length ? `${selectedIndex + 1} / ${filteredPoints.length}` : '0 / 0'}
            </span>
          </div>

          {bookingFilter !== 'all' && coords.pickup && coords.delivery ? (
            <p className="mt-2 text-[10px] text-slate-500">
              Planned route (orange) is for this booking only. Max off-route{' '}
              {deviation.maxDeviationM > 0 ? `${deviation.maxDeviationM} m` : '—'}.
            </p>
          ) : (
            <p className="mt-2 text-[10px] text-slate-500">
              Planned route shows when a single booking is selected. Cross-job view draws recorded
              GPS only. Point lists stay in CSV/GeoJSON export.
            </p>
          )}
        </>
      ) : null}
    </div>
  )
}

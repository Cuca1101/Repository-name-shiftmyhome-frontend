import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatDateTimeUK } from '../../lib/formatDateDisplay'
import { fetchDriverLocationHistoryForDriver } from '../../lib/data/driverLocationHistoryRepository'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import {
  analyzeRouteDeviation,
  buildGpsPointsCsv,
  buildGpsPointsGeoJson,
  detectGpsGaps,
  detectLocationStops,
  downloadTextFile,
  filterGpsPointsByStage,
  orderGpsPointsByTime,
  resolveGpsStageBounds,
} from '../../lib/jobLocationAnalytics'
import { resolveQuoteCollectionAddress, resolveQuoteDeliveryAddress } from '../../lib/quoteAddressResolve'
import { geocodeAddressCached } from '../../lib/operationsMapGeocodeCache'
import JobGpsHistoryMap from '../admin-workflow/JobGpsHistoryMap'

function formatAccuracy(accuracy) {
  if (accuracy == null || !Number.isFinite(Number(accuracy))) return '—'
  const n = Number(accuracy)
  return n >= 10 ? `${Math.round(n)} m` : `${n.toFixed(1)} m`
}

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

  const stops = useMemo(() => detectLocationStops(filteredPoints), [filteredPoints])
  const gaps = useMemo(() => detectGpsGaps(filteredPoints), [filteredPoints])
  const deviation = useMemo(
    () => analyzeRouteDeviation(filteredPoints, coords.pickup, coords.delivery),
    [filteredPoints, coords.pickup, coords.delivery],
  )

  const hasTrail = filteredPoints.length >= 2
  const selected = filteredPoints[selectedIndex] || null
  const exportBase = `gps-driver-${String(driverName || did || 'driver').replace(/[^\w-]+/g, '_')}`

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
    if (!filteredPoints.length) return
    downloadTextFile(`${exportBase}.csv`, buildGpsPointsCsv(filteredPoints), 'text/csv;charset=utf-8')
  }

  function handleDownloadGeoJson() {
    if (!filteredPoints.length) return
    downloadTextFile(
      `${exportBase}.geojson`,
      `${JSON.stringify(buildGpsPointsGeoJson(filteredPoints), null, 2)}\n`,
      'application/geo+json;charset=utf-8',
    )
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
            disabled={!filteredPoints.length}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Download CSV
          </button>
          <button
            type="button"
            onClick={handleDownloadGeoJson}
            disabled={!filteredPoints.length}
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

          {selected ? (
            <div className="mt-2 rounded-lg border border-violet-100 bg-violet-50/60 px-3 py-2 text-xs text-slate-800">
              <p className="font-semibold text-violet-900">Selected GPS point</p>
              <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
                <div>
                  <dt className="text-slate-500">Time</dt>
                  <dd className="font-medium tabular-nums">{formatDateTimeUK(selected.recorded_at)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Coordinates</dt>
                  <dd className="font-medium tabular-nums">
                    {selected.lat.toFixed(5)}, {selected.lng.toFixed(5)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">GPS precision</dt>
                  <dd className="font-medium">{formatAccuracy(selected.accuracy)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Booking ID</dt>
                  <dd className="break-all font-mono text-[10px] font-medium">
                    {selected.quote_id || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Driver ID</dt>
                  <dd className="break-all font-mono text-[10px] font-medium">
                    {selected.driver_id || did}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          {hasTrail ? (
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-2">
                <dt className="text-slate-500">GPS points</dt>
                <dd className="text-lg font-bold text-slate-900">{filteredPoints.length}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <dt className="text-slate-500">Bookings</dt>
                <dd className="text-lg font-bold text-slate-900">
                  {bookingFilter === 'all' ? bookingIds.length : 1}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <dt className="text-slate-500">Stops (≥3 min)</dt>
                <dd className="text-lg font-bold text-slate-900">{stops.length}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <dt className="text-slate-500">Gaps</dt>
                <dd className="text-lg font-bold text-slate-900">{gaps.length}</dd>
              </div>
            </dl>
          ) : null}

          {bookingFilter !== 'all' && coords.pickup && coords.delivery ? (
            <p className="mt-2 text-[10px] text-slate-500">
              Planned route (orange) is for this booking only. Max off-route{' '}
              {deviation.maxDeviationM > 0 ? `${deviation.maxDeviationM} m` : '—'}.
            </p>
          ) : (
            <p className="mt-2 text-[10px] text-slate-500">
              Planned route shows when a single booking is selected. Cross-job view draws recorded
              GPS only.
            </p>
          )}

          <div className="mt-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              GPS points table
            </p>
            <div className="mt-1.5 max-h-56 overflow-auto rounded-lg border border-slate-200">
              <table className="min-w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2 py-1.5">#</th>
                    <th className="px-2 py-1.5">Time</th>
                    <th className="px-2 py-1.5">Lat</th>
                    <th className="px-2 py-1.5">Lng</th>
                    <th className="px-2 py-1.5">Precision</th>
                    <th className="px-2 py-1.5">Booking</th>
                    <th className="px-2 py-1.5">Driver</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPoints.map((p, i) => (
                    <tr
                      key={p.id || `${p.recorded_at}-${i}`}
                      className={`cursor-pointer border-t border-slate-100 ${
                        i === selectedIndex ? 'bg-violet-50' : 'hover:bg-slate-50'
                      }`}
                      onClick={() => {
                        setPlaying(false)
                        setSelectedIndex(i)
                      }}
                    >
                      <td className="px-2 py-1 tabular-nums text-slate-500">{i + 1}</td>
                      <td className="whitespace-nowrap px-2 py-1 tabular-nums">
                        {formatDateTimeUK(p.recorded_at)}
                      </td>
                      <td className="px-2 py-1 tabular-nums">{p.lat.toFixed(5)}</td>
                      <td className="px-2 py-1 tabular-nums">{p.lng.toFixed(5)}</td>
                      <td className="px-2 py-1">{formatAccuracy(p.accuracy)}</td>
                      <td className="max-w-[6rem] truncate px-2 py-1 font-mono text-[10px]">
                        {quoteLabels[p.quote_id] || p.quote_id || '—'}
                      </td>
                      <td className="max-w-[6rem] truncate px-2 py-1 font-mono text-[10px]">
                        {p.driver_id || did}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {hasTrail ? (
            <p className="mt-2 text-[10px] text-slate-500">
              First point {formatDateTimeUK(filteredPoints[0].recorded_at)} · Last{' '}
              {formatDateTimeUK(filteredPoints[filteredPoints.length - 1].recorded_at)}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

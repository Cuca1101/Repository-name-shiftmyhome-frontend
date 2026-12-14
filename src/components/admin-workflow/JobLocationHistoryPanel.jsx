import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatDateTimeUK } from '../../lib/formatDateDisplay'
import { fetchDriverLocationHistoryForQuote } from '../../lib/data/driverLocationHistoryRepository'
import {
  analyzeGpsStageIndicators,
  analyzeRouteDeviation,
  buildGpsPointsCsv,
  buildGpsPointsGeoJson,
  detectGpsGaps,
  detectLocationStops,
  downloadTextFile,
  filterGpsPointsByStage,
  resolveGpsStageBounds,
} from '../../lib/jobLocationAnalytics'
import { resolveQuoteCollectionAddress, resolveQuoteDeliveryAddress } from '../../lib/quoteAddressResolve'
import { geocodeAddressCached } from '../../lib/operationsMapGeocodeCache'
import JobGpsHistoryMap from './JobGpsHistoryMap'

/**
 * @param {number | null | undefined} accuracy
 */
function formatAccuracy(accuracy) {
  if (accuracy == null || !Number.isFinite(Number(accuracy))) return '—'
  const n = Number(accuracy)
  return n >= 10 ? `${Math.round(n)} m` : `${n.toFixed(1)} m`
}

/**
 * Per-job GPS trail: map, playback, stage filter, table, export.
 */
export default function JobLocationHistoryPanel({
  quote,
  linkedJob = null,
  mapboxToken = '',
  statusHistory = [],
}) {
  const quoteId = quote?.id != null ? String(quote.id) : ''
  const driverIdFallback =
    quote?.assigned_driver_id != null ? String(quote.assigned_driver_id) : ''
  const [points, setPoints] = useState([])
  const [loading, setLoading] = useState(false)
  const [coords, setCoords] = useState({ pickup: null, delivery: null })
  const [stageFilter, setStageFilter] = useState(/** @type {'all' | 'collection' | 'delivery' | 'pre_job'} */ ('all'))
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const playRef = useRef(null)

  const load = useCallback(async () => {
    if (!quoteId) return
    setLoading(true)
    try {
      const rows = await fetchDriverLocationHistoryForQuote(quoteId)
      setPoints(rows)
      setSelectedIndex(0)
      setPlaying(false)
    } finally {
      setLoading(false)
    }
  }, [quoteId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!mapboxToken || !quote) return
    let cancelled = false
    void (async () => {
      const puAddr = resolveQuoteCollectionAddress(quote, linkedJob)
      const dlAddr = resolveQuoteDeliveryAddress(quote, linkedJob)
      const pickup =
        puAddr && puAddr !== '—' ? await geocodeAddressCached(puAddr, mapboxToken) : null
      const delivery =
        dlAddr && dlAddr !== '—' ? await geocodeAddressCached(dlAddr, mapboxToken) : null
      if (!cancelled) setCoords({ pickup, delivery })
    })()
    return () => {
      cancelled = true
    }
  }, [quote, linkedJob, mapboxToken])

  const stageBounds = useMemo(() => resolveGpsStageBounds(statusHistory), [statusHistory])
  const filteredPoints = useMemo(
    () => filterGpsPointsByStage(points, stageFilter, stageBounds),
    [points, stageFilter, stageBounds],
  )

  useEffect(() => {
    setSelectedIndex(0)
    setPlaying(false)
  }, [stageFilter, points.length])

  const stops = useMemo(() => detectLocationStops(filteredPoints), [filteredPoints])
  const gaps = useMemo(() => detectGpsGaps(filteredPoints), [filteredPoints])
  const deviation = useMemo(
    () => analyzeRouteDeviation(filteredPoints, coords.pickup, coords.delivery),
    [filteredPoints, coords.pickup, coords.delivery],
  )
  const indicators = useMemo(
    () => analyzeGpsStageIndicators(points, coords.pickup, coords.delivery, stageBounds),
    [points, coords.pickup, coords.delivery, stageBounds],
  )

  const hasTrail = filteredPoints.length >= 2
  const offRoute = deviation.offRoutePct >= 15 || deviation.maxDeviationM >= 500
  const selected = filteredPoints[selectedIndex] || null
  const bookingIdShown = selected?.quote_id || quoteId || '—'
  const driverIdShown = selected?.driver_id || driverIdFallback || '—'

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

  const exportBase = `gps-${String(quote?.quote_ref || quoteId || 'job').replace(/[^\w-]+/g, '_')}`

  function handleDownloadCsv() {
    if (!filteredPoints.length) return
    downloadTextFile(
      `${exportBase}.csv`,
      buildGpsPointsCsv(filteredPoints),
      'text/csv;charset=utf-8',
    )
  }

  function handleDownloadGeoJson() {
    if (!filteredPoints.length) return
    downloadTextFile(
      `${exportBase}.geojson`,
      `${JSON.stringify(buildGpsPointsGeoJson(filteredPoints), null, 2)}\n`,
      'application/geo+json;charset=utf-8',
    )
  }

  const stageButtons = [
    { id: 'all', label: 'All' },
    { id: 'pre_job', label: 'Pre-job' },
    { id: 'collection', label: 'Collection' },
    { id: 'delivery', label: 'Delivery' },
  ]

  return (
    <div className="border-t border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Driver GPS history
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            Recorded trail for this booking — planned vs GPS, gaps, playback, export. History is kept
            after completion and reload.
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
        <p className="mt-3 text-sm text-slate-500">Loading GPS trail…</p>
      ) : null}

      {!loading && points.length === 0 ? (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No GPS points recorded yet. Driver must be on duty with location enabled and job started
          in the mobile app. Points appear on the Operations Map → Drivers tab.
        </p>
      ) : null}

      {points.length > 0 ? (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="GPS stage filter">
            {stageButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                role="tab"
                aria-selected={stageFilter === btn.id}
                onClick={() => setStageFilter(/** @type {typeof stageFilter} */ (btn.id))}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                  stageFilter === btn.id
                    ? 'bg-brand-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="mt-3 min-h-[280px]">
            <JobGpsHistoryMap
              token={mapboxToken || String(import.meta.env.VITE_MAPBOX_TOKEN || '').trim()}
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
                // Restart from the first point so the violet trail draws progressively.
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
              aria-label="GPS time cursor"
              disabled={filteredPoints.length < 2}
            />
            <span className="tabular-nums text-[11px] text-slate-600">
              {filteredPoints.length
                ? `${selectedIndex + 1} / ${filteredPoints.length}`
                : '0 / 0'}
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
                  <dd className="break-all font-mono text-[10px] font-medium">{bookingIdShown}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Driver ID</dt>
                  <dd className="break-all font-mono text-[10px] font-medium">{driverIdShown}</dd>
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
                <dt className="text-slate-500">Stops (≥3 min)</dt>
                <dd className="text-lg font-bold text-slate-900">{stops.length}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <dt className="text-slate-500">Max off-route</dt>
                <dd className="text-lg font-bold text-slate-900">
                  {deviation.maxDeviationM > 0 ? `${deviation.maxDeviationM} m` : '—'}
                </dd>
              </div>
              <div className={`rounded-lg p-2 ${offRoute ? 'bg-amber-50' : 'bg-emerald-50'}`}>
                <dt className={offRoute ? 'text-amber-800' : 'text-emerald-800'}>Deviation</dt>
                <dd
                  className={`text-lg font-bold ${offRoute ? 'text-amber-900' : 'text-emerald-900'}`}
                >
                  {offRoute ? `${deviation.offRoutePct}% off line` : 'On route'}
                </dd>
              </div>
            </dl>
          ) : null}

          <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <div className="rounded-lg border border-slate-100 bg-slate-50/80 p-2">
              <dt className="text-slate-500">First GPS point</dt>
              <dd className="font-semibold text-slate-900">
                {indicators.firstPointAt ? formatDateTimeUK(indicators.firstPointAt) : '—'}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50/80 p-2">
              <dt className="text-slate-500">Journey start (Left for collection)</dt>
              <dd className="font-semibold text-slate-900">
                {indicators.journeyStartAt ? formatDateTimeUK(indicators.journeyStartAt) : '—'}
              </dd>
              {indicators.preJobIncludedInAll ? (
                <p className="mt-1 text-[10px] text-amber-800">
                  Pre-job breadcrumbs exist before journey start — included in All, excluded from
                  Collection/Delivery filters.
                </p>
              ) : null}
            </div>
          </dl>

          <div className="mt-2 overflow-x-auto rounded-lg border border-slate-100">
            <table className="min-w-full text-left text-[11px]">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-2 py-1.5">Stage</th>
                  <th className="px-2 py-1.5">Points</th>
                  <th className="px-2 py-1.5">Max off-route</th>
                  <th className="px-2 py-1.5">Deviation</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Overall', indicators.overall],
                  ['Pre-job', indicators.preJob],
                  ['Collection', indicators.collection],
                  ['Delivery', indicators.delivery],
                ].map(([label, row]) => (
                  <tr key={label} className="border-t border-slate-100">
                    <td className="px-2 py-1.5 font-semibold text-slate-800">{label}</td>
                    <td className="px-2 py-1.5 tabular-nums">{row.pointCount}</td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {row.maxDeviationM > 0 ? `${row.maxDeviationM} m` : '—'}
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {row.pointCount ? `${row.offRoutePct}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 text-[10px] leading-snug text-slate-500">{indicators.method}</p>

          {gaps.length > 0 ? (
            <p className="mt-2 rounded-md bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-900">
              {gaps.length} GPS gap{gaps.length === 1 ? '' : 's'} (≥5 min between points) marked as
              red dots on the map. The violet trail still connects every recorded point in time order.
            </p>
          ) : null}

          {stops.length > 0 ? (
            <div className="mt-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Stops</p>
              <ul className="mt-1.5 max-h-40 space-y-1.5 overflow-y-auto">
                {stops.map((s, i) => (
                  <li
                    key={`${s.startedAt}-${i}`}
                    className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-semibold text-slate-800">Stop {i + 1}</span>
                    <span className="tabular-nums text-slate-600">
                      {formatDateTimeUK(s.startedAt)} → {formatDateTimeUK(s.endedAt)}
                    </span>
                    <span className="w-full font-medium text-brand-700">
                      Parked ~{s.dwellMinutes} min ({s.pointCount} readings)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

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
                        {p.quote_id || quoteId || '—'}
                      </td>
                      <td className="max-w-[6rem] truncate px-2 py-1 font-mono text-[10px]">
                        {p.driver_id || driverIdFallback || '—'}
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatDateTimeUK } from '../../lib/formatDateDisplay'
import { fetchDriverLocationHistoryForQuote } from '../../lib/data/driverLocationHistoryRepository'
import {
  buildGpsPointsCsv,
  buildGpsPointsGeoJson,
  downloadTextFile,
  filterGpsPointsByHistoryWindow,
  filterGpsPointsByStage,
  formatExportRangeSlug,
  fromDatetimeLocalValue,
  resolveJobGpsHistoryWindow,
  resolveGpsStageBounds,
  toDatetimeLocalValue,
} from '../../lib/jobLocationAnalytics'
import { resolveQuoteCollectionAddress, resolveQuoteDeliveryAddress } from '../../lib/quoteAddressResolve'
import { geocodeAddressCached } from '../../lib/operationsMapGeocodeCache'
import JobGpsHistoryMap from './JobGpsHistoryMap'
import GpsExportRangeControls from './GpsExportRangeControls'

/**
 * Per-job GPS trail: map, playback, stage filter, export.
 * Point/stop lists stay in CSV/GeoJSON only — not shown on screen.
 */
export default function JobLocationHistoryPanel({
  quote,
  linkedJob = null,
  mapboxToken = '',
  statusHistory = [],
}) {
  const quoteId = quote?.id != null ? String(quote.id) : ''
  const driverName = String(quote?.assigned_driver_name || '').trim()
  const [points, setPoints] = useState([])
  const [loading, setLoading] = useState(false)
  const [coords, setCoords] = useState({ pickup: null, delivery: null })
  const [stageFilter, setStageFilter] = useState(/** @type {'all' | 'collection' | 'delivery' | 'pre_job'} */ ('all'))
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [exportStartLocal, setExportStartLocal] = useState('')
  const [exportEndLocal, setExportEndLocal] = useState('')
  const playRef = useRef(null)

  const historyWindow = useMemo(
    () =>
      resolveJobGpsHistoryWindow(quote, statusHistory, {
        completedAt: linkedJob?.completed_at != null ? String(linkedJob.completed_at) : '',
      }),
    [quote, statusHistory, linkedJob],
  )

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
    setExportStartLocal(toDatetimeLocalValue(historyWindow.startIso))
    setExportEndLocal(toDatetimeLocalValue(historyWindow.endIso))
  }, [historyWindow.startIso, historyWindow.endIso])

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
  const windowPoints = useMemo(
    () => filterGpsPointsByHistoryWindow(points, historyWindow),
    [points, historyWindow],
  )
  const filteredPoints = useMemo(
    () => filterGpsPointsByStage(windowPoints, stageFilter, stageBounds),
    [windowPoints, stageFilter, stageBounds],
  )

  const exportRangeIso = useMemo(() => {
    const startIso = fromDatetimeLocalValue(exportStartLocal) || historyWindow.startIso
    const endIso = fromDatetimeLocalValue(exportEndLocal) || historyWindow.endIso
    return { startIso, endIso }
  }, [exportStartLocal, exportEndLocal, historyWindow.startIso, historyWindow.endIso])

  const exportPoints = useMemo(
    () => filterGpsPointsByHistoryWindow(filteredPoints, exportRangeIso),
    [filteredPoints, exportRangeIso],
  )

  useEffect(() => {
    setSelectedIndex(0)
    setPlaying(false)
  }, [stageFilter, windowPoints.length])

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

  const exportOpts = {
    driverName,
    exportRangeStart: exportRangeIso.startIso,
    exportRangeEnd: exportRangeIso.endIso,
  }
  const exportBase = `gps-${String(quote?.quote_ref || quoteId || 'job').replace(/[^\w-]+/g, '_')}-${formatExportRangeSlug(exportRangeIso.startIso, exportRangeIso.endIso)}`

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
    setExportStartLocal(toDatetimeLocalValue(historyWindow.startIso))
    setExportEndLocal(toDatetimeLocalValue(historyWindow.endIso))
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
          <p className="mt-2 text-[10px] text-slate-500">
            Map window: job start −24h
            {historyWindow.startIso ? ` (${formatDateTimeUK(historyWindow.startIso)})` : ''} →
            completion
            {historyWindow.endIso ? ` (${formatDateTimeUK(historyWindow.endIso)})` : ''}.{' '}
            {windowPoints.length} of {points.length} recorded points in window.
          </p>

          <GpsExportRangeControls
            startValue={exportStartLocal}
            endValue={exportEndLocal}
            onStartChange={setExportStartLocal}
            onEndChange={setExportEndLocal}
            onReset={resetExportRange}
            hint={`Export downloads ${exportPoints.length} point${exportPoints.length === 1 ? '' : 's'} in the selected range (defaults to the −24h → completion window). Filename includes the range.`}
          />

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

        </>
      ) : null}
    </div>
  )
}

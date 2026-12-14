import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import {
  buildGpsTrailGeoJson,
  buildPlannedRouteGeoJson,
  detectGpsGaps,
  orderGpsPointsByTime,
} from '../../lib/jobLocationAnalytics'

const FRAME =
  'relative h-[240px] min-h-[240px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:h-[280px] sm:min-h-[280px]'

const SRC = {
  planned: 'gps-hist-planned',
  recordedFull: 'gps-hist-recorded-full',
  recorded: 'gps-hist-recorded',
  gaps: 'gps-hist-gaps',
  points: 'gps-hist-points',
}
const LYR = {
  planned: 'gps-hist-planned-line',
  recordedFull: 'gps-hist-recorded-full-line',
  recorded: 'gps-hist-recorded-line',
  gaps: 'gps-hist-gaps-circle',
  points: 'gps-hist-points-circle',
  pointsSelected: 'gps-hist-points-selected',
}

/** Gap markers at breadcrumb breaks — not long straight connectors (those looked like first→last). */
function buildGpsGapMarkersGeoJson(gaps) {
  return {
    type: 'FeatureCollection',
    features: (gaps || []).flatMap((g, i) => [
      {
        type: 'Feature',
        properties: { kind: 'gps_gap', index: i + 1, role: 'from' },
        geometry: { type: 'Point', coordinates: [g.from.lng, g.from.lat] },
      },
      {
        type: 'Feature',
        properties: { kind: 'gps_gap', index: i + 1, role: 'to' },
        geometry: { type: 'Point', coordinates: [g.to.lng, g.to.lat] },
      },
    ]),
  }
}

function emptyFc() {
  return { type: 'FeatureCollection', features: [] }
}

function stopPin(number, color, label) {
  const wrap = document.createElement('div')
  wrap.setAttribute('aria-label', label)
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;pointer-events:none;'
  const num = document.createElement('span')
  num.textContent = String(number)
  num.style.cssText = `width:28px;height:28px;border-radius:9999px;display:flex;align-items:center;justify-content:center;color:#fff;border:2px solid #fff;background:${color};font:800 13px Inter,Segoe UI,system-ui,sans-serif;box-shadow:0 2px 6px rgba(15,23,42,0.35);`
  wrap.appendChild(num)
  return wrap
}

/**
 * Planned (orange) vs recorded GPS (violet) map for job details history.
 * Recorded trail follows the time cursor: points[0..playhead] as a continuous line.
 * Container pattern matches CustomerLeadRouteMap: Mapbox mounts on the sized host itself.
 */
export default function JobGpsHistoryMap({
  token,
  pickup,
  delivery,
  points,
  selectedIndex,
  onSelectIndex,
  cursorIndex = null,
  playing = false,
}) {
  const accessToken = String(token || import.meta.env.VITE_MAPBOX_TOKEN || '').trim()
  const hostRef = useRef(null)
  const mapRef = useRef(null)
  const stopMarkersRef = useRef([])
  const cursorMarkerRef = useRef(null)
  const pointsRef = useRef(points)
  const pickupRef = useRef(pickup)
  const deliveryRef = useRef(delivery)
  pointsRef.current = points
  pickupRef.current = pickup
  deliveryRef.current = delivery
  const [mapReady, setMapReady] = useState(0)
  const [initError, setInitError] = useState('')
  const onSelectRef = useRef(onSelectIndex)
  onSelectRef.current = onSelectIndex

  useEffect(() => {
    const host = hostRef.current
    if (!host || !accessToken) return undefined

    let cancelled = false
    let map = null
    /** @type {number[]} */
    let timers = []
    /** @type {ResizeObserver | undefined} */
    let resizeObserver
    /** @type {ResizeObserver | undefined} */
    let sizeObserver

    const start = () => {
      if (cancelled || map) return
      const box = host.getBoundingClientRect()
      if (box.width < 2 || box.height < 2) return

      try {
        mapboxgl.accessToken = accessToken
        const pu = pickupRef.current
        const pts = pointsRef.current || []
        const center = pu
          ? [pu.lng, pu.lat]
          : pts[0]
            ? [pts[0].lng, pts[0].lat]
            : [-3.2, 55.95]

        map = new mapboxgl.Map({
          container: host,
          style: 'mapbox://styles/mapbox/streets-v12',
          center,
          zoom: 11,
          attributionControl: true,
        })
        mapRef.current = map
        map.addControl(new mapboxgl.NavigationControl({ visualizePitch: false }), 'top-right')
        setInitError('')

        const onLoad = () => {
          if (cancelled || !map) return
          try {
            if (!map.getSource(SRC.planned)) {
              map.addSource(SRC.planned, { type: 'geojson', data: emptyFc() })
              map.addLayer({
                id: LYR.planned,
                type: 'line',
                source: SRC.planned,
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': '#ea580c', 'line-width': 3, 'line-opacity': 0.45 },
              })
              map.setPaintProperty(LYR.planned, 'line-dasharray', [2, 2])
            }
            // Full ordered GPS track (every breadcrumb) — always underneath playback.
            if (!map.getSource(SRC.recordedFull)) {
              map.addSource(SRC.recordedFull, { type: 'geojson', data: emptyFc() })
              map.addLayer({
                id: LYR.recordedFull,
                type: 'line',
                source: SRC.recordedFull,
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': '#a78bfa', 'line-width': 4, 'line-opacity': 0.35 },
              })
            }
            if (!map.getSource(SRC.recorded)) {
              map.addSource(SRC.recorded, { type: 'geojson', data: emptyFc() })
              map.addLayer({
                id: LYR.recorded,
                type: 'line',
                source: SRC.recorded,
                layout: { 'line-join': 'round', 'line-cap': 'round' },
                paint: { 'line-color': '#6d28d9', 'line-width': 5, 'line-opacity': 1 },
              })
            }
            if (!map.getSource(SRC.gaps)) {
              map.addSource(SRC.gaps, { type: 'geojson', data: emptyFc() })
              map.addLayer({
                id: LYR.gaps,
                type: 'circle',
                source: SRC.gaps,
                paint: {
                  'circle-radius': 6,
                  'circle-color': '#f43f5e',
                  'circle-stroke-width': 2,
                  'circle-stroke-color': '#fff',
                  'circle-opacity': 0.95,
                },
              })
            }
            if (!map.getSource(SRC.points)) {
              map.addSource(SRC.points, { type: 'geojson', data: emptyFc() })
              map.addLayer({
                id: LYR.points,
                type: 'circle',
                source: SRC.points,
                paint: {
                  'circle-radius': 5,
                  'circle-color': '#6d28d9',
                  'circle-stroke-width': 1,
                  'circle-stroke-color': '#fff',
                  'circle-opacity': 0.9,
                },
              })
              map.addLayer({
                id: LYR.pointsSelected,
                type: 'circle',
                source: SRC.points,
                filter: ['==', ['to-number', ['get', 'index']], -1],
                paint: {
                  'circle-radius': 9,
                  'circle-color': '#db2777',
                  'circle-stroke-width': 2,
                  'circle-stroke-color': '#fff',
                },
              })
              map.on('click', LYR.points, (e) => {
                const idx = Number(e.features?.[0]?.properties?.index)
                if (Number.isFinite(idx)) onSelectRef.current?.(idx)
              })
              map.on('mouseenter', LYR.points, () => {
                map.getCanvas().style.cursor = 'pointer'
              })
              map.on('mouseleave', LYR.points, () => {
                map.getCanvas().style.cursor = ''
              })
            }
            setMapReady((n) => n + 1)
          } catch (err) {
            setInitError(err instanceof Error ? err.message : 'Map layers failed to load')
          }
        }

        if (map.isStyleLoaded()) onLoad()
        else map.once('load', onLoad)

        const resize = () => {
          try {
            map?.resize()
          } catch {
            /* ignore */
          }
        }
        timers = [80, 250, 600].map((ms) => window.setTimeout(resize, ms))
        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => resize())
          resizeObserver.observe(host)
        }
      } catch (err) {
        setInitError(err instanceof Error ? err.message : 'Map failed to start')
        map = null
        mapRef.current = null
      }
    }

    start()
    // Retry when the host gets a real size (same pattern as CustomerLeadRouteMap).
    if (!map && typeof ResizeObserver !== 'undefined') {
      sizeObserver = new ResizeObserver(() => start())
      sizeObserver.observe(host)
    }
    timers.push(window.setTimeout(start, 100), window.setTimeout(start, 400))

    return () => {
      cancelled = true
      timers.forEach((id) => window.clearTimeout(id))
      resizeObserver?.disconnect()
      sizeObserver?.disconnect()
      stopMarkersRef.current.forEach((m) => {
        try {
          m.remove()
        } catch {
          /* ignore */
        }
      })
      stopMarkersRef.current = []
      try {
        cursorMarkerRef.current?.remove()
      } catch {
        /* ignore */
      }
      cursorMarkerRef.current = null
      try {
        map?.remove()
      } catch {
        /* ignore */
      }
      mapRef.current = null
    }
  }, [accessToken])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return

    // Time-ordered full track for the active stage filter — every breadcrumb, never endpoints-only.
    const ordered = orderGpsPointsByTime(points)
    const planned = buildPlannedRouteGeoJson(pickup, delivery)
    const fullTrack = buildGpsTrailGeoJson(ordered)
    const pointFc = {
      type: 'FeatureCollection',
      features: ordered.map((p, i) => ({
        type: 'Feature',
        properties: { index: i, recorded_at: p.recorded_at, accuracy_m: p.accuracy ?? null },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      })),
    }

    try {
      map.resize()
      map.getSource(SRC.planned)?.setData(planned)
      map.getSource(SRC.recordedFull)?.setData(fullTrack)
      map.getSource(SRC.points)?.setData(pointFc)
      map.getSource(SRC.gaps)?.setData(buildGpsGapMarkersGeoJson(detectGpsGaps(ordered)))
    } catch {
      /* style may still be loading */
    }

    stopMarkersRef.current.forEach((m) => {
      try {
        m.remove()
      } catch {
        /* ignore */
      }
    })
    stopMarkersRef.current = []
    if (pickup) {
      stopMarkersRef.current.push(
        new mapboxgl.Marker({ element: stopPin(1, '#ea580c', 'Collection'), anchor: 'bottom' })
          .setLngLat([pickup.lng, pickup.lat])
          .addTo(map),
      )
    }
    if (delivery) {
      stopMarkersRef.current.push(
        new mapboxgl.Marker({ element: stopPin(2, '#059669', 'Delivery'), anchor: 'bottom' })
          .setLngLat([delivery.lng, delivery.lat])
          .addTo(map),
      )
    }

    const bounds = new mapboxgl.LngLatBounds()
    let has = false
    const extend = (lng, lat) => {
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return
      bounds.extend([lng, lat])
      has = true
    }
    if (pickup) extend(pickup.lng, pickup.lat)
    if (delivery) extend(delivery.lng, delivery.lat)
    ordered.forEach((p) => extend(p.lng, p.lat))
    if (has) {
      try {
        map.fitBounds(bounds, { padding: 48, duration: 0, maxZoom: 14 })
      } catch {
        /* ignore */
      }
    }
  }, [mapReady, pickup, delivery, points])

  // Progressive bright trail: LineString through every ordered point up to the time cursor.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return

    const ordered = orderGpsPointsByTime(points)
    const last = Math.max(ordered.length - 1, 0)
    const raw = cursorIndex != null ? cursorIndex : selectedIndex
    let playhead = Number.isFinite(raw) ? Math.max(0, Math.min(Number(raw), last)) : last
    // Idle: draw the complete ordered track. Playing: grow through every point in sequence.
    if (!playing && playhead === 0 && last > 0) playhead = last

    const visible = ordered.slice(0, playhead + 1)
    const recorded = buildGpsTrailGeoJson(visible)

    try {
      map.getSource(SRC.recorded)?.setData(recorded)
      if (map.getLayer(LYR.pointsSelected)) {
        map.setFilter(LYR.pointsSelected, ['==', ['to-number', ['get', 'index']], playhead])
      }
    } catch {
      /* ignore */
    }

    const point = visible[visible.length - 1] || null
    if (!point) {
      try {
        cursorMarkerRef.current?.remove()
      } catch {
        /* ignore */
      }
      cursorMarkerRef.current = null
      return
    }
    if (!cursorMarkerRef.current) {
      const el = document.createElement('div')
      el.style.cssText =
        'width:14px;height:14px;border-radius:9999px;background:#db2777;border:2px solid #fff;box-shadow:0 0 0 3px rgba(219,39,119,0.35);'
      cursorMarkerRef.current = new mapboxgl.Marker({ element: el }).setLngLat([point.lng, point.lat]).addTo(map)
    } else {
      cursorMarkerRef.current.setLngLat([point.lng, point.lat])
    }
  }, [mapReady, points, selectedIndex, cursorIndex, playing])

  if (!accessToken) {
    return (
      <div className={`${FRAME} flex items-center justify-center bg-slate-100 text-xs text-slate-500`}>
        Mapbox token missing — GPS trail map unavailable.
      </div>
    )
  }

  return (
    <div className="relative">
      <div
        ref={hostRef}
        className={FRAME}
        role="img"
        aria-label="Driver GPS history map"
        style={{ height: 280 }}
      />
      <div className="pointer-events-none absolute bottom-2 left-2 z-10 rounded-md bg-white/90 px-2 py-1 text-[10px] font-semibold text-slate-700 shadow">
        <span className="mr-2 text-orange-600">— Planned</span>
        <span className="mr-2 text-violet-700">— Recorded GPS (all points)</span>
        <span className="text-rose-600">● Gap</span>
      </div>
      {initError ? (
        <p className="mt-1 text-[11px] text-rose-700">Map error: {initError}</p>
      ) : null}
      {!mapReady && !initError ? (
        <p className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-xs text-slate-600">
          Loading GPS map…
        </p>
      ) : null}
    </div>
  )
}

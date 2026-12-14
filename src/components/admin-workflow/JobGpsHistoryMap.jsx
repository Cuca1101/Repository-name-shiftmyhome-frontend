import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import {
  buildGpsGapConnectorsGeoJson,
  buildGpsTrailSegmentsGeoJson,
  buildPlannedRouteGeoJson,
  detectGpsGaps,
} from '../../lib/jobLocationAnalytics'

const FRAME =
  'relative h-[240px] min-h-[240px] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100 sm:h-[280px]'

const SRC = {
  planned: 'gps-hist-planned',
  recorded: 'gps-hist-recorded',
  gaps: 'gps-hist-gaps',
  points: 'gps-hist-points',
}
const LYR = {
  planned: 'gps-hist-planned-line',
  recorded: 'gps-hist-recorded-line',
  gaps: 'gps-hist-gaps-line',
  points: 'gps-hist-points-circle',
  pointsSelected: 'gps-hist-points-selected',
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
 * @param {{
 *   token: string,
 *   pickup: { lng: number, lat: number } | null,
 *   delivery: { lng: number, lat: number } | null,
 *   points: Array<{ lng: number, lat: number, recorded_at: string, accuracy?: number | null }>,
 *   selectedIndex: number,
 *   onSelectIndex: (index: number) => void,
 *   cursorIndex: number | null,
 * }} props
 */
export default function JobGpsHistoryMap({
  token,
  pickup,
  delivery,
  points,
  selectedIndex,
  onSelectIndex,
  cursorIndex = null,
}) {
  const hostRef = useRef(null)
  const mapRef = useRef(null)
  const stopMarkersRef = useRef([])
  const cursorMarkerRef = useRef(null)
  const [mapReady, setMapReady] = useState(0)
  const onSelectRef = useRef(onSelectIndex)
  onSelectRef.current = onSelectIndex

  useEffect(() => {
    const host = hostRef.current
    if (!host || !token) return undefined
    let cancelled = false
    let map = null
    let timers = []
    let observer

    const start = () => {
      if (cancelled || map) return
      const box = host.getBoundingClientRect()
      if (box.width < 2 || box.height < 2) return

      mapboxgl.accessToken = token
      const center = pickup
        ? [pickup.lng, pickup.lat]
        : points[0]
          ? [points[0].lng, points[0].lat]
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

      const onLoad = () => {
        map.addSource(SRC.planned, { type: 'geojson', data: emptyFc() })
        map.addLayer({
          id: LYR.planned,
          type: 'line',
          source: SRC.planned,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#ea580c', 'line-width': 3, 'line-opacity': 0.55, 'line-dasharray': [2, 2] },
        })

        map.addSource(SRC.gaps, { type: 'geojson', data: emptyFc() })
        map.addLayer({
          id: LYR.gaps,
          type: 'line',
          source: SRC.gaps,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#f43f5e', 'line-width': 3, 'line-opacity': 0.85, 'line-dasharray': [1, 2] },
        })

        map.addSource(SRC.recorded, { type: 'geojson', data: emptyFc() })
        map.addLayer({
          id: LYR.recorded,
          type: 'line',
          source: SRC.recorded,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#7c3aed', 'line-width': 4, 'line-opacity': 0.9 },
        })

        map.addSource(SRC.points, { type: 'geojson', data: emptyFc() })
        map.addLayer({
          id: LYR.points,
          type: 'circle',
          source: SRC.points,
          paint: {
            'circle-radius': 4,
            'circle-color': '#6d28d9',
            'circle-stroke-width': 1,
            'circle-stroke-color': '#fff',
            'circle-opacity': 0.85,
          },
        })
        map.addLayer({
          id: LYR.pointsSelected,
          type: 'circle',
          source: SRC.points,
          filter: ['==', ['get', 'index'], -1],
          paint: {
            'circle-radius': 8,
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

        setMapReady((n) => n + 1)
      }

      if (map.isStyleLoaded()) onLoad()
      else map.once('load', onLoad)

      const resize = () => {
        try {
          map.resize()
        } catch {
          /* ignore */
        }
      }
      timers = [80, 250].map((ms) => window.setTimeout(resize, ms))
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => resize())
        observer.observe(host)
      }
    }

    start()
    return () => {
      cancelled = true
      timers.forEach((id) => window.clearTimeout(id))
      observer?.disconnect()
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once per token
  }, [token])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return

    const gaps = detectGpsGaps(points)
    const planned = buildPlannedRouteGeoJson(pickup, delivery)
    const recorded = buildGpsTrailSegmentsGeoJson(points, gaps)
    const gapLines = buildGpsGapConnectorsGeoJson(gaps)
    const pointFc = {
      type: 'FeatureCollection',
      features: points.map((p, i) => ({
        type: 'Feature',
        properties: { index: i, recorded_at: p.recorded_at, accuracy_m: p.accuracy ?? null },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      })),
    }

    try {
      map.getSource(SRC.planned)?.setData(planned)
      map.getSource(SRC.recorded)?.setData(recorded)
      map.getSource(SRC.gaps)?.setData(gapLines)
      map.getSource(SRC.points)?.setData(pointFc)
      if (map.getLayer(LYR.pointsSelected)) {
        map.setFilter(LYR.pointsSelected, ['==', ['get', 'index'], selectedIndex])
      }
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
    points.forEach((p) => extend(p.lng, p.lat))
    if (has) {
      try {
        map.fitBounds(bounds, { padding: 48, duration: 0, maxZoom: 14 })
      } catch {
        /* ignore */
      }
    }
  }, [mapReady, pickup, delivery, points, selectedIndex])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const idx = cursorIndex != null ? cursorIndex : selectedIndex
    const point = Number.isFinite(idx) ? points[idx] : null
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
  }, [mapReady, cursorIndex, selectedIndex, points])

  if (!token) {
    return (
      <div className={`${FRAME} flex items-center justify-center text-xs text-slate-500`}>
        Mapbox token missing — GPS trail map unavailable.
      </div>
    )
  }

  return (
    <div className={FRAME}>
      <div ref={hostRef} className="absolute inset-0" />
      <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-white/90 px-2 py-1 text-[10px] font-semibold text-slate-700 shadow">
        <span className="mr-2 text-orange-600">— Planned</span>
        <span className="mr-2 text-violet-700">— Recorded GPS</span>
        <span className="text-rose-600">┄ Gap</span>
      </div>
    </div>
  )
}

/**
 * GPS trail analytics: stops (dwell) and deviation from planned pickup→delivery line.
 */

function toRad(d) {
  return (d * Math.PI) / 180
}

/**
 * @param {number} lng1
 * @param {number} lat1
 * @param {number} lng2
 * @param {number} lat2
 * @returns {number} metres
 */
export function haversineMetres(lng1, lat1, lng2, lat2) {
  const R = 6371000
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

/**
 * @param {{ lng: number, lat: number }} p
 * @param {{ lng: number, lat: number }} a
 * @param {{ lng: number, lat: number }} b
 */
function pointToSegmentDistanceM(p, a, b) {
  const dx = b.lng - a.lng
  const dy = b.lat - a.lat
  if (dx === 0 && dy === 0) return haversineMetres(p.lng, p.lat, a.lng, a.lat)
  const t = Math.max(
    0,
    Math.min(1, ((p.lng - a.lng) * dx + (p.lat - a.lat) * dy) / (dx * dx + dy * dy)),
  )
  const projLng = a.lng + t * dx
  const projLat = a.lat + t * dy
  return haversineMetres(p.lng, p.lat, projLng, projLat)
}

/**
 * @param {Array<{ lng: number, lat: number, recorded_at?: string }>} points
 * @param {{ lng: number, lat: number }} pickup
 * @param {{ lng: number, lat: number }} delivery
 * @param {{ thresholdM?: number }} [opts]
 */
export function analyzeRouteDeviation(points, pickup, delivery, opts = {}) {
  const thresholdM = opts.thresholdM ?? 400
  if (!points?.length || !pickup || !delivery) {
    return { maxDeviationM: 0, offRouteSamples: 0, offRoutePct: 0 }
  }
  let maxDeviationM = 0
  let offRouteSamples = 0
  for (const p of points) {
    const d = pointToSegmentDistanceM(p, pickup, delivery)
    if (d > maxDeviationM) maxDeviationM = d
    if (d > thresholdM) offRouteSamples += 1
  }
  const offRoutePct = points.length
    ? Math.round((offRouteSamples / points.length) * 100)
    : 0
  return { maxDeviationM: Math.round(maxDeviationM), offRouteSamples, offRoutePct }
}

/**
 * Cluster slow/stationary GPS into stops.
 *
 * @param {Array<{ lng: number, lat: number, recorded_at: string, speed?: number | null }>} points
 * @param {{ minDwellMs?: number, clusterRadiusM?: number }} [opts]
 */
export function detectLocationStops(points, opts = {}) {
  const minDwellMs = opts.minDwellMs ?? 3 * 60 * 1000
  const clusterRadiusM = opts.clusterRadiusM ?? 80
  if (!points?.length) return []

  const sorted = [...points].sort(
    (a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime(),
  )

  /** @type {typeof sorted} */
  let cluster = []
  /** @type {ReturnType<typeof detectLocationStops>} */
  const stops = []

  const flushCluster = () => {
    if (cluster.length < 2) {
      cluster = []
      return
    }
    const start = cluster[0].recorded_at
    const end = cluster[cluster.length - 1].recorded_at
    const dwellMs = new Date(end).getTime() - new Date(start).getTime()
    if (dwellMs < minDwellMs) {
      cluster = []
      return
    }
    const mid = cluster[Math.floor(cluster.length / 2)]
    stops.push({
      lng: mid.lng,
      lat: mid.lat,
      startedAt: start,
      endedAt: end,
      dwellMinutes: Math.round(dwellMs / 60000),
      pointCount: cluster.length,
    })
    cluster = []
  }

  for (const p of sorted) {
    if (!cluster.length) {
      cluster.push(p)
      continue
    }
    const last = cluster[cluster.length - 1]
    const dist = haversineMetres(last.lng, last.lat, p.lng, p.lat)
    const slow = p.speed == null || Number(p.speed) < 1.5
    const lastSlow = last.speed == null || Number(last.speed) < 1.5
    if (dist <= clusterRadiusM && (slow || lastSlow)) {
      cluster.push(p)
    } else {
      flushCluster()
      cluster = [p]
    }
  }
  flushCluster()
  return stops
}

/**
 * Every breadcrumb with valid coordinates, oldest → newest.
 * Does not drop to first/last — the full sequence is the vehicle track.
 * @param {Array<{ lng: number, lat: number, recorded_at?: string }>} points
 */
export function orderGpsPointsByTime(points) {
  return [...(points || [])]
    .filter((p) => Number.isFinite(Number(p?.lng)) && Number.isFinite(Number(p?.lat)))
    .sort((a, b) => {
      const ta = new Date(a.recorded_at || 0).getTime()
      const tb = new Date(b.recorded_at || 0).getTime()
      const na = Number.isFinite(ta) ? ta : 0
      const nb = Number.isFinite(tb) ? tb : 0
      return na - nb
    })
    .map((p) => ({
      ...p,
      lng: Number(p.lng),
      lat: Number(p.lat),
    }))
}

/**
 * Recorded GPS track as one LineString through every ordered point (not endpoints only).
 * @param {Array<{ lng: number, lat: number, recorded_at?: string }>} points
 */
export function buildGpsTrailGeoJson(points) {
  const ordered = orderGpsPointsByTime(points)
  const coords = ordered.map((p) => [p.lng, p.lat])
  if (coords.length < 2) {
    return { type: 'FeatureCollection', features: [] }
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { kind: 'gps_trail', point_count: coords.length },
        geometry: { type: 'LineString', coordinates: coords },
      },
    ],
  }
}

/**
 * @param {ReturnType<typeof detectLocationStops>} stops
 */
export function buildStopMarkersGeoJson(stops) {
  return {
    type: 'FeatureCollection',
    features: (stops || []).map((s, i) => ({
      type: 'Feature',
      properties: {
        kind: 'gps_stop',
        index: i + 1,
        dwellMinutes: s.dwellMinutes,
        label: `${s.dwellMinutes} min`,
      },
      geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
    })),
  }
}

/** Default gap when successive breadcrumbs are farther apart than this (ms). */
export const GPS_GAP_THRESHOLD_MS = 5 * 60 * 1000

/**
 * @param {Array<{ lng: number, lat: number, recorded_at: string }>} points
 * @param {{ gapMs?: number }} [opts]
 */
export function detectGpsGaps(points, opts = {}) {
  const gapMs = opts.gapMs ?? GPS_GAP_THRESHOLD_MS
  const sorted = [...(points || [])].sort(
    (a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime(),
  )
  /** @type {Array<{ fromIndex: number, toIndex: number, fromAt: string, toAt: string, gapMs: number, from: { lng: number, lat: number }, to: { lng: number, lat: number } }>} */
  const gaps = []
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1]
    const next = sorted[i]
    const dt = new Date(next.recorded_at).getTime() - new Date(prev.recorded_at).getTime()
    if (!Number.isFinite(dt) || dt < gapMs) continue
    gaps.push({
      fromIndex: i - 1,
      toIndex: i,
      fromAt: prev.recorded_at,
      toAt: next.recorded_at,
      gapMs: dt,
      from: { lng: prev.lng, lat: prev.lat },
      to: { lng: next.lng, lat: next.lat },
    })
  }
  return gaps
}

/**
 * Recorded trail split at GPS gaps (no line drawn across a gap).
 * @param {Array<{ lng: number, lat: number, recorded_at: string }>} points
 * @param {ReturnType<typeof detectGpsGaps>} [gaps]
 */
export function buildGpsTrailSegmentsGeoJson(points, gaps = detectGpsGaps(points)) {
  const sorted = [...(points || [])].sort(
    (a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime(),
  )
  if (sorted.length < 2) return { type: 'FeatureCollection', features: [] }

  const breakAfter = new Set((gaps || []).map((g) => g.fromIndex))
  /** @type {Array<Array<[number, number]>>} */
  const segments = []
  /** @type {Array<[number, number]>} */
  let current = []
  for (let i = 0; i < sorted.length; i += 1) {
    current.push([sorted[i].lng, sorted[i].lat])
    if (breakAfter.has(i)) {
      if (current.length >= 2) segments.push(current)
      current = []
    }
  }
  if (current.length >= 2) segments.push(current)

  return {
    type: 'FeatureCollection',
    features: segments.map((coordinates, i) => ({
      type: 'Feature',
      properties: { kind: 'gps_recorded', segment: i + 1 },
      geometry: { type: 'LineString', coordinates },
    })),
  }
}

/**
 * Dashed connectors across GPS gaps (visual only — not continuous recorded track).
 * @param {ReturnType<typeof detectGpsGaps>} gaps
 */
export function buildGpsGapConnectorsGeoJson(gaps) {
  return {
    type: 'FeatureCollection',
    features: (gaps || []).map((g, i) => ({
      type: 'Feature',
      properties: {
        kind: 'gps_gap',
        index: i + 1,
        gapMinutes: Math.round(g.gapMs / 60000),
      },
      geometry: {
        type: 'LineString',
        coordinates: [
          [g.from.lng, g.from.lat],
          [g.to.lng, g.to.lat],
        ],
      },
    })),
  }
}

/**
 * Planned collection→delivery line (straight reference used for deviation %).
 * @param {{ lng: number, lat: number } | null} pickup
 * @param {{ lng: number, lat: number } | null} delivery
 */
export function buildPlannedRouteGeoJson(pickup, delivery) {
  if (!pickup || !delivery) return { type: 'FeatureCollection', features: [] }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { kind: 'planned_route' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [pickup.lng, pickup.lat],
            [delivery.lng, delivery.lat],
          ],
        },
      },
    ],
  }
}

/**
 * Stage time windows from job_status_history (same status sets as admin live stage).
 * @param {Array<Record<string, unknown>>} historyRows
 */
export function resolveGpsStageBounds(historyRows = []) {
  const COLLECTION_START = new Set([
    'on_way',
    'started',
    'start',
    'in_progress',
    'on_the_way',
    'left_for_collection',
  ])
  const COLLECTION_COMPLETE = new Set([
    'pickup_completed',
    'loaded',
    'collection_finished',
    'items_collected',
  ])
  const DELIVERY_START = new Set(['in_transit', 'left_for_delivery', 'on_way_to_delivery'])
  const DELIVERY_COMPLETE = new Set(['completed', 'complete', 'delivered'])

  const norm = (raw) => String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  const atOf = (row) => String(row?.occurred_at || row?.created_at || '').trim()

  const sorted = [...(historyRows || [])]
    .filter((row) => row && !row.corrects_event_id)
    .sort((a, b) => new Date(atOf(a) || 0).getTime() - new Date(atOf(b) || 0).getTime())

  let journeyStart = ''
  let collectionEnd = ''
  let deliveryStart = ''
  let deliveryEnd = ''

  for (const row of sorted) {
    const status = norm(row.status)
    const at = atOf(row)
    if (!status || !at) continue
    if (COLLECTION_START.has(status) && !journeyStart) journeyStart = at
    if (COLLECTION_COMPLETE.has(status) && journeyStart && !collectionEnd) collectionEnd = at
    if (DELIVERY_START.has(status) && !deliveryStart) deliveryStart = at
    if (DELIVERY_COMPLETE.has(status) && !deliveryEnd) deliveryEnd = at
  }

  if (!deliveryStart && collectionEnd) deliveryStart = collectionEnd

  return {
    journeyStart,
    collectionEnd,
    deliveryStart,
    deliveryEnd,
    /** Points before driver taps Start / Left for collection */
    preJob: { start: null, end: journeyStart || null },
    collection: { start: journeyStart || null, end: deliveryStart || collectionEnd || null },
    delivery: { start: deliveryStart || null, end: deliveryEnd || null },
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Per-job GPS history window: (acceptance or Start) minus 24 hours → job completion.
 * Includes pre-job movement so route-to-job deviations are visible.
 *
 * @param {Record<string, unknown> | null | undefined} quote
 * @param {Array<Record<string, unknown>>} [statusHistory]
 * @param {{ completedAt?: string }} [opts]
 */
export function resolveJobGpsHistoryWindow(quote, statusHistory = [], opts = {}) {
  const bounds = resolveGpsStageBounds(statusHistory)
  const assignedAt = String(quote?.assigned_at || '').trim()
  const completedAt = String(
    opts.completedAt || quote?.completed_at || bounds.deliveryEnd || '',
  ).trim()
  const startEvent = bounds.journeyStart || assignedAt
  let startMs = startEvent ? new Date(startEvent).getTime() : NaN
  if (Number.isFinite(startMs)) startMs -= DAY_MS
  let endMs = completedAt ? new Date(completedAt).getTime() : NaN
  if (!Number.isFinite(endMs)) endMs = Date.now()

  return {
    startIso: Number.isFinite(startMs) ? new Date(startMs).toISOString() : null,
    endIso: Number.isFinite(endMs) ? new Date(endMs).toISOString() : null,
    startEvent: startEvent || null,
    journeyStart: bounds.journeyStart || null,
    assignedAt: assignedAt || null,
    completedAt: completedAt || null,
    bounds,
  }
}

/**
 * @param {Array<{ recorded_at: string }>} points
 * @param {{ startIso?: string | null, endIso?: string | null }} window
 */
export function filterGpsPointsByHistoryWindow(points, window) {
  const ordered = orderGpsPointsByTime(points)
  if (!window?.startIso && !window?.endIso) return ordered
  const startMs = window.startIso ? new Date(window.startIso).getTime() : null
  const endMs = window.endIso ? new Date(window.endIso).getTime() : null
  return ordered.filter((p) => {
    const t = new Date(p.recorded_at).getTime()
    if (!Number.isFinite(t)) return false
    if (startMs != null && Number.isFinite(startMs) && t < startMs) return false
    if (endMs != null && Number.isFinite(endMs) && t > endMs) return false
    return true
  })
}

/**
 * UK (Europe/London) date / hour / minute / second parts for export rows.
 * @param {string | null | undefined} iso
 */
export function gpsExportTimestampParts(iso) {
  const empty = { date: '', hour: '', minute: '', second: '', recorded_at: iso ? String(iso) : '' }
  if (!iso) return empty
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return empty
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  /** @type {Record<string, string>} */
  const parts = {}
  for (const p of fmt.formatToParts(d)) {
    if (p.type !== 'literal') parts[p.type] = p.value
  }
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: parts.hour || '',
    minute: parts.minute || '',
    second: parts.second || '',
    recorded_at: String(iso),
  }
}

/**
 * Value for <input type="datetime-local"> in Europe/London (minute precision).
 * @param {string | null | undefined} iso
 */
export function toDatetimeLocalValue(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const parts = gpsExportTimestampParts(iso)
  if (!parts.date || !parts.hour) return ''
  return `${parts.date}T${parts.hour}:${parts.minute}`
}

/**
 * Parse datetime-local (Europe/London wall clock) back to ISO UTC.
 * @param {string} localValue
 */
export function fromDatetimeLocalValue(localValue) {
  const s = String(localValue || '').trim()
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const h = Number(m[4])
  const mi = Number(m[5])
  let t = Date.UTC(y, mo - 1, d, h, mi, 0)
  for (let i = 0; i < 5; i += 1) {
    const parts = gpsExportTimestampParts(new Date(t).toISOString())
    const [py, pmo, pd] = String(parts.date || '')
      .split('-')
      .map(Number)
    const ph = Number(parts.hour)
    const pmi = Number(parts.minute)
    if (!py || !Number.isFinite(ph)) break
    const deltaMin =
      (((y - py) * 12 + (mo - pmo)) * 31 + (d - pd)) * 24 * 60 + (h - ph) * 60 + (mi - pmi)
    if (deltaMin === 0) break
    t += deltaMin * 60 * 1000
  }
  return new Date(t).toISOString()
}

/**
 * @param {string | null | undefined} startIso
 * @param {string | null | undefined} endIso
 */
export function formatExportRangeSlug(startIso, endIso) {
  const a = gpsExportTimestampParts(startIso)
  const b = gpsExportTimestampParts(endIso)
  const left = a.date && a.hour ? `${a.date}_${a.hour}${a.minute}` : 'start'
  const right = b.date && b.hour ? `${b.date}_${b.hour}${b.minute}` : 'end'
  return `${left}_to_${right}`
}

/**
 * @param {Array<{ recorded_at: string }>} points
 * @param {'all' | 'collection' | 'delivery' | 'pre_job'} stage
 * @param {ReturnType<typeof resolveGpsStageBounds>} bounds
 */
export function filterGpsPointsByStage(points, stage, bounds) {
  const ordered = orderGpsPointsByTime(points)
  if (!ordered.length || stage === 'all') return ordered
  const window =
    stage === 'collection'
      ? bounds.collection
      : stage === 'delivery'
        ? bounds.delivery
        : bounds.preJob

  const startMs = window.start ? new Date(window.start).getTime() : null
  const endMs = window.end ? new Date(window.end).getTime() : null

  return ordered.filter((p) => {
    const t = new Date(p.recorded_at).getTime()
    if (!Number.isFinite(t)) return false
    if (stage === 'pre_job') {
      if (endMs == null) return true
      return t < endMs
    }
    if (startMs != null && t < startMs) return false
    if (endMs != null && t > endMs) return false
    return true
  })
}

/**
 * Indicators shown on job details GPS history (max off-route / deviation / first point / journey start).
 * Method: max off-route = max haversine distance from each GPS sample to the straight
 * planned pickup→delivery segment. Deviation % = share of samples farther than thresholdM
 * from that segment. First GPS point = earliest breadcrumb on the quote. Journey start =
 * first collection Start event in status history (may be after pre-job breadcrumbs).
 *
 * @param {Array<{ lng: number, lat: number, recorded_at: string }>} points
 * @param {{ lng: number, lat: number } | null} pickup
 * @param {{ lng: number, lat: number } | null} delivery
 * @param {ReturnType<typeof resolveGpsStageBounds>} bounds
 * @param {{ thresholdM?: number }} [opts]
 */
export function analyzeGpsStageIndicators(points, pickup, delivery, bounds, opts = {}) {
  const thresholdM = opts.thresholdM ?? 400
  const mk = (slice) => {
    const deviation = analyzeRouteDeviation(slice, pickup, delivery, { thresholdM })
    return {
      pointCount: slice.length,
      firstPointAt: slice[0]?.recorded_at || null,
      lastPointAt: slice.length ? slice[slice.length - 1].recorded_at : null,
      ...deviation,
    }
  }

  const all = [...(points || [])].sort(
    (a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime(),
  )
  const preJob = filterGpsPointsByStage(all, 'pre_job', bounds)
  const collection = filterGpsPointsByStage(all, 'collection', bounds)
  const deliveryPts = filterGpsPointsByStage(all, 'delivery', bounds)

  return {
    method:
      'Max off-route = furthest sample from the straight planned collection→delivery line. Deviation % = samples > threshold from that line. First point = earliest GPS on this booking. Journey start = Left for collection (status history). Pre-job points before journey start are kept but excluded from collection/delivery stage filters.',
    thresholdM,
    journeyStartAt: bounds.journeyStart || null,
    firstPointAt: all[0]?.recorded_at || null,
    preJobIncludedInAll: preJob.length > 0,
    overall: mk(all),
    preJob: mk(preJob),
    collection: mk(collection),
    delivery: mk(deliveryPts),
  }
}

/**
 * @param {Array<Record<string, unknown>>} points
 * @param {{
 *   driverName?: string,
 *   exportRangeStart?: string | null,
 *   exportRangeEnd?: string | null,
 * }} [opts]
 */
export function buildGpsPointsGeoJson(points, opts = {}) {
  const driverName = String(opts.driverName || '').trim()
  const rangeStart = opts.exportRangeStart ? String(opts.exportRangeStart) : null
  const rangeEnd = opts.exportRangeEnd ? String(opts.exportRangeEnd) : null
  return {
    type: 'FeatureCollection',
    properties: {
      export_range_start: rangeStart,
      export_range_end: rangeEnd,
      export_range_slug: formatExportRangeSlug(rangeStart, rangeEnd),
      driver_name: driverName || null,
      point_count: (points || []).length,
    },
    features: (points || []).map((p, i) => {
      const ts = gpsExportTimestampParts(/** @type {string} */ (p.recorded_at))
      return {
        type: 'Feature',
        properties: {
          index: i + 1,
          recorded_at: ts.recorded_at,
          date: ts.date,
          hour: ts.hour,
          minute: ts.minute,
          second: ts.second,
          accuracy_m: p.accuracy ?? null,
          booking_id: p.quote_id || null,
          driver_id: p.driver_id || null,
          driver_name: driverName || null,
          status: p.status ?? null,
          speed: p.speed ?? null,
          heading: p.heading ?? null,
          id: p.id || null,
        },
        geometry: {
          type: 'Point',
          coordinates: [Number(p.lng), Number(p.lat)],
        },
      }
    }),
  }
}

/**
 * @param {Array<Record<string, unknown>>} points
 * @param {{
 *   driverName?: string,
 *   exportRangeStart?: string | null,
 *   exportRangeEnd?: string | null,
 * }} [opts]
 */
export function buildGpsPointsCsv(points, opts = {}) {
  const driverName = String(opts.driverName || '').trim()
  const rangeStart = opts.exportRangeStart ? String(opts.exportRangeStart) : ''
  const rangeEnd = opts.exportRangeEnd ? String(opts.exportRangeEnd) : ''
  const header = [
    'index',
    'latitude',
    'longitude',
    'recorded_at',
    'date',
    'hour',
    'minute',
    'second',
    'accuracy_m',
    'booking_id',
    'driver_id',
    'driver_name',
    'status',
    'speed',
    'heading',
    'id',
  ]
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = []
  if (rangeStart || rangeEnd) {
    lines.push(
      `# export_range_start=${rangeStart}; export_range_end=${rangeEnd}; export_range_slug=${formatExportRangeSlug(rangeStart, rangeEnd)}`,
    )
  }
  lines.push(header.join(','))
  ;(points || []).forEach((p, i) => {
    const ts = gpsExportTimestampParts(/** @type {string} */ (p.recorded_at))
    lines.push(
      [
        i + 1,
        p.lat,
        p.lng,
        ts.recorded_at,
        ts.date,
        ts.hour,
        ts.minute,
        ts.second,
        p.accuracy ?? '',
        p.quote_id || '',
        p.driver_id || '',
        driverName,
        p.status ?? '',
        p.speed ?? '',
        p.heading ?? '',
        p.id || '',
      ]
        .map(esc)
        .join(','),
    )
  })
  return `${lines.join('\n')}\n`
}

/**
 * @param {string} filename
 * @param {string} content
 * @param {string} mime
 */
export function downloadTextFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

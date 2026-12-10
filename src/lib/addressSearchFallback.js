/**
 * Address suggestions when Snap / Ideal / Google Places are down or quota-limited.
 * Uses the existing Mapbox token (already required for distance / pricing routes).
 */
import {
  extractUkPostcode,
  geocodeAddress,
  searchGeocodingSuggestions,
} from './mapboxRouteApi'

const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i

function isUkPostcodeQuery(value) {
  return UK_POSTCODE.test(String(value || '').trim())
}

function mapboxToken() {
  return String(import.meta.env.VITE_MAPBOX_TOKEN || '').trim()
}

export function hasMapboxAddressSearch() {
  return Boolean(mapboxToken())
}

const STREET_WORD =
  /\b(street|st|road|rd|drive|dr|grove|avenue|ave|lane|ln|close|crescent|cres|place|pl|terrace|way|walk|court|ct|gardens|garden|row|park|hill|view|parade|square|mews|rise|gate|green|brae|wynd|loan)\b/i

/**
 * @param {string} placeName
 * @param {number} lng
 * @param {number} lat
 * @param {string} id
 */
export function placeFromMapboxFeature(placeName, lng, lat, id) {
  const cleaned = String(placeName || '')
    .replace(/,\s*(United Kingdom|UK)\s*$/i, '')
    .trim()
  const postcode = extractUkPostcode(cleaned)
  const parts = cleaned
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const first = parts[0] || cleaned
  const doorMatch = first.match(/^(\d+[A-Za-z]?)\s+(.+)$/)
  return {
    source: 'mapbox',
    formattedAddress: cleaned,
    houseNumber: doorMatch?.[1] || '',
    subpremise: '',
    street: doorMatch?.[2] || first,
    town: parts.length > 1 ? parts[1].replace(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i, '').trim() : '',
    postcode,
    country: 'United Kingdom',
    placeId: String(id || ''),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  }
}

function suggestionRow(place, id) {
  if (!place?.formattedAddress || place.lng == null || place.lat == null) return null
  return {
    id: id || place.placeId || place.formattedAddress,
    source: 'mapbox',
    label: place.formattedAddress,
    main: place.formattedAddress,
    secondary: '',
    door: place.houseNumber,
    place,
  }
}

/** Street line without a door number — postcode search asks for the number after pick. */
function streetOnlyRow(place, id) {
  const street = String(place?.street || '')
    .replace(/^\d+[A-Za-z]?\s+/, '')
    .trim()
  if (!street || isUkPostcodeQuery(street)) return null
  const town = String(place?.town || '').trim()
  const postcode = String(place?.postcode || '').trim()
  const label = [street, town, postcode].filter(Boolean).join(', ')
  return suggestionRow(
    {
      ...place,
      houseNumber: '',
      street,
      formattedAddress: label,
    },
    id || `street:${street}:${postcode}`.toLowerCase(),
  )
}

function showsStreet(item) {
  const label = String(item?.label || item?.main || item?.place?.formattedAddress || '')
  const street = String(item?.place?.street || '')
  if (item?.place?.houseNumber) return true
  if (STREET_WORD.test(label) || STREET_WORD.test(street)) return true
  return Boolean(street && !isUkPostcodeQuery(street))
}

function compactPostcode(value) {
  return String(value || '').replace(/\s+/g, '').toLowerCase()
}

/**
 * @param {number} lng
 * @param {number} lat
 * @param {string} token
 */
async function reverseAddressFeatures(lng, lat, token) {
  try {
    const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json`)
    url.searchParams.set('access_token', token)
    url.searchParams.set('types', 'address')
    url.searchParams.set('limit', '8')
    url.searchParams.set('country', 'gb')
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return []
    const data = await res.json()
    return (data.features || [])
      .map((f) => {
        const c = f.center
        if (!Array.isArray(c) || c.length < 2) return null
        return {
          id: String(f.id || `${c[0]},${c[1]}`),
          placeName: String(f.place_name || f.text || ''),
          lng: c[0],
          lat: c[1],
        }
      })
      .filter(Boolean)
  } catch {
    return []
  }
}

/**
 * @param {number} lat
 * @param {number} lng
 */
async function nearestRoadNames(lat, lng) {
  try {
    const response = await fetch(
      `https://router.project-osrm.org/nearest/v1/driving/${lng},${lat}?number=8`,
      { signal: AbortSignal.timeout(8000) },
    )
    if (!response.ok) return []
    const data = await response.json()
    const names = []
    for (const point of data.waypoints || []) {
      const name = String(point.name || '').trim()
      if (!name || names.some((existing) => existing.toLowerCase() === name.toLowerCase())) continue
      names.push(name)
      if (names.length === 4) break
    }
    return names
  } catch {
    return []
  }
}

/**
 * @param {string} query
 * @param {string} token
 * @param {{ lng: number, lat: number }} proximity
 */
async function searchAddressesNear(query, token, proximity) {
  try {
    const path = encodeURIComponent(query.trim())
    const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${path}.json`)
    url.searchParams.set('access_token', token)
    url.searchParams.set('country', 'gb')
    url.searchParams.set('types', 'address')
    url.searchParams.set('limit', '5')
    url.searchParams.set('proximity', `${proximity.lng},${proximity.lat}`)
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return []
    const data = await res.json()
    return (data.features || [])
      .map((f) => {
        const c = f.center
        if (!Array.isArray(c) || c.length < 2) return null
        return {
          id: String(f.id || `${c[0]},${c[1]}`),
          placeName: String(f.place_name || f.text || ''),
          lng: c[0],
          lat: c[1],
        }
      })
      .filter(Boolean)
  } catch {
    return []
  }
}

/**
 * Turn a bare UK postcode into unique street suggestions (no door numbers).
 * @param {string} postcode
 * @param {string} token
 */
async function streetsForPostcode(postcode, token) {
  const pc = extractUkPostcode(postcode) || String(postcode || '').trim()
  const compactWanted = compactPostcode(pc)
  if (!pc || !token) return []

  const anchorFeatures = await searchGeocodingSuggestions(pc, token, { types: 'postcode' })
  const fallbackAnchors =
    anchorFeatures.length > 0 ? anchorFeatures : await searchGeocodingSuggestions(pc, token)
  const anchor =
    fallbackAnchors.find((f) => compactPostcode(extractUkPostcode(f.placeName)) === compactWanted) ||
    fallbackAnchors[0]
  if (!anchor || anchor.lng == null || anchor.lat == null) return []

  /** @type {Map<string, NonNullable<ReturnType<typeof suggestionRow>>>} */
  const byStreet = new Map()
  const addFeature = (feature) => {
    const place = placeFromMapboxFeature(feature.placeName, feature.lng, feature.lat, feature.id)
    const row = streetOnlyRow(place, feature.id)
    if (!row || !showsStreet(row)) return
    const featurePc = compactPostcode(place.postcode)
    if (compactWanted && featurePc && featurePc !== compactWanted) {
      if (!featurePc.startsWith(compactWanted.slice(0, 3))) return
    }
    const key = `${row.place.street}|${featurePc || compactWanted}`.toLowerCase()
    if (!byStreet.has(key)) byStreet.set(key, row)
  }

  const reverse = await reverseAddressFeatures(anchor.lng, anchor.lat, token)
  for (const feature of reverse) addFeature(feature)

  const anchorPlace = placeFromMapboxFeature(anchor.placeName, anchor.lng, anchor.lat, anchor.id)
  const area = String(anchorPlace.town || '').trim()
  const roads = await nearestRoadNames(anchor.lat, anchor.lng)
  for (const road of roads) {
    // Prefer the known road name even when reverse geocode only returned door pins.
    const roadRow = streetOnlyRow(
      {
        source: 'mapbox',
        formattedAddress: [road, area, pc].filter(Boolean).join(', '),
        houseNumber: '',
        subpremise: '',
        street: road,
        town: area,
        postcode: pc,
        country: 'United Kingdom',
        placeId: `road:${road}:${pc}`,
        lat: anchor.lat,
        lng: anchor.lng,
      },
      `road:${road}:${pc}`,
    )
    if (roadRow) {
      const key = `${road}|${compactWanted}`.toLowerCase()
      if (!byStreet.has(key)) byStreet.set(key, roadRow)
    }

    const hits = await searchAddressesNear(`${road}, ${pc}`, token, {
      lng: anchor.lng,
      lat: anchor.lat,
    })
    for (const feature of hits) addFeature(feature)
    if (byStreet.size >= 8) break
  }

  const rows = [...byStreet.values()]
  const exact = rows.filter((row) => compactPostcode(row.place?.postcode) === compactWanted)
  return (exact.length > 0 ? exact : rows).slice(0, 8)
}

/**
 * Autocomplete rows compatible with QuoteStepAddressCard / MapboxAddressField.
 * @param {string} query
 */
export async function suggestMapboxUkPlaces(query) {
  const token = mapboxToken()
  const text = String(query || '').trim()
  if (!token || text.length < 2) return []

  if (isUkPostcodeQuery(text)) {
    const streets = await streetsForPostcode(text, token)
    if (streets.length > 0) return streets
  }

  // Prefer door/street hits when the customer types a full or partial address.
  let features = await searchGeocodingSuggestions(text, token, { types: 'address', limit: 8 })
  if (features.length === 0) {
    features = await searchGeocodingSuggestions(text, token, {
      types: 'address,place,locality,neighborhood,postcode',
      limit: 8,
    })
  }
  const wantedPc = extractUkPostcode(text)
  const compactWanted = compactPostcode(wantedPc)
  const mapped = features
    .map((feature) =>
      suggestionRow(
        placeFromMapboxFeature(feature.placeName, feature.lng, feature.lat, feature.id),
        feature.id,
      ),
    )
    .filter(Boolean)

  if (!compactWanted) return mapped
  const matched = mapped.filter((item) => {
    const compact = compactPostcode(item.place?.postcode || extractUkPostcode(item.label))
    return compact === compactWanted || compact.startsWith(compactWanted.slice(0, 4))
  })
  return matched.length > 0 ? matched : mapped
}

/**
 * Fill lat/lng for a typed or directory address when Google Places is unavailable.
 * @param {string} query
 */
export async function geocodeUkAddressFallback(query) {
  const token = mapboxToken()
  const text = String(query || '').trim()
  if (!token || text.length < 3) return null
  const hit = await geocodeAddress(text, token)
  if (!hit || hit.lng == null || hit.lat == null) return null
  return placeFromMapboxFeature(text, hit.lng, hit.lat, `geocode:${hit.lng},${hit.lat}`)
}

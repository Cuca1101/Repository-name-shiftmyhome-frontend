/**
 * Address suggestions when Snap / Ideal / Google Places are down or quota-limited.
 * Uses the existing Mapbox token (already required for distance / pricing routes).
 */
import {
  extractUkPostcode,
  geocodeAddress,
  searchGeocodingSuggestions,
} from './mapboxRouteApi'

function mapboxToken() {
  return String(import.meta.env.VITE_MAPBOX_TOKEN || '').trim()
}

export function hasMapboxAddressSearch() {
  return Boolean(mapboxToken())
}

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

/**
 * Autocomplete rows compatible with QuoteStepAddressCard / MapboxAddressField.
 * @param {string} query
 */
export async function suggestMapboxUkPlaces(query) {
  const token = mapboxToken()
  const text = String(query || '').trim()
  if (!token || text.length < 2) return []
  const features = await searchGeocodingSuggestions(text, token)
  const wantedPc = extractUkPostcode(text)
  const compactWanted = wantedPc.replace(/\s+/g, '').toLowerCase()
  const mapped = features
    .map((feature) => {
      const place = placeFromMapboxFeature(feature.placeName, feature.lng, feature.lat, feature.id)
      if (!place.formattedAddress || place.lng == null || place.lat == null) return null
      return {
        id: feature.id,
        source: 'mapbox',
        label: place.formattedAddress,
        main: place.formattedAddress,
        secondary: '',
        door: place.houseNumber,
        place,
      }
    })
    .filter(Boolean)

  // Exact UK postcode searches should not return unrelated English postcodes with the same inward code.
  if (!compactWanted) return mapped
  const matched = mapped.filter((item) => {
    const compact = String(item.place?.postcode || extractUkPostcode(item.label) || '')
      .replace(/\s+/g, '')
      .toLowerCase()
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

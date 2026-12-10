/**
 * Single UK address suggestion pipeline for public quote, admin phone booking,
 * review confirmation, portal, and any other address field.
 *
 * Order: Royal Mail directory (Snap → Ideal) → Google Places → Mapbox.
 * Bare postcodes collapse to unique streets (no door list). Full addresses keep door matches.
 */
import { lookupDirectoryPostcode } from './snapAddress'
import {
  GOOGLE_ADDRESS_MIN_QUERY,
  createAddressSessionToken,
  hasGoogleMapsKey,
  isUkPostcodeQuery,
  suggestUkPlaces,
  withPostcodeStreets,
} from './googlePlaces'
import { hasMapboxAddressSearch, suggestMapboxUkPlaces } from './addressSearchFallback'

const STREET_WORD =
  /\b(street|st|road|rd|drive|dr|avenue|ave|lane|close|crescent|place|terrace|way|walk|court|gardens|park|brae|wynd|grove|row|hill|view|square|mews|rise|gate|green|loan)\b/i

/**
 * True when either Google or Mapbox can power autocomplete.
 */
export function hasUkAddressSearch() {
  return hasGoogleMapsKey() || hasMapboxAddressSearch()
}

/**
 * Whether a suggestion already names a street / door (not a bare postcode centroid).
 * @param {unknown} item
 */
export function suggestionShowsStreet(item) {
  const label = String(item?.label || item?.main || item?.place?.formattedAddress || '')
  const street = String(item?.place?.street || '')
  if (item?.place?.houseNumber || item?.door) return true
  return STREET_WORD.test(`${label} ${street}`)
}

/**
 * @param {unknown[]} rows
 */
export function listHasStreet(rows) {
  return Array.isArray(rows) && rows.some(suggestionShowsStreet)
}

/**
 * Resolve a suggestion that already carries a place object (Snap / Ideal / Mapbox).
 * @param {unknown} item
 */
export function isDirectoryStyleSuggestion(item) {
  return (
    item?.source === 'snap' ||
    item?.source === 'ideal' ||
    item?.source === 'mapbox' ||
    Boolean(item?.place)
  )
}

function streetNameFromItem(item) {
  const fromPlace = String(item?.place?.street || '')
    .replace(/^\d+[A-Za-z]?\s+/, '')
    .trim()
  if (fromPlace && !isUkPostcodeQuery(fromPlace)) return fromPlace
  const label = String(item?.label || item?.main || item?.place?.formattedAddress || '').trim()
  const first = label.split(',')[0]?.trim() || ''
  const withoutDoor = first.replace(/^\d+[A-Za-z]?\s+/, '').trim()
  if (withoutDoor && !isUkPostcodeQuery(withoutDoor) && STREET_WORD.test(withoutDoor)) {
    return withoutDoor
  }
  return withoutDoor && !isUkPostcodeQuery(withoutDoor) ? withoutDoor : ''
}

/**
 * Collapse door lists (Snap / Ideal / Mapbox pins) into unique streets.
 * The form asks for the house number after the street is picked.
 * @param {unknown[]} rows
 */
export function collapseToStreetSuggestions(rows) {
  /** @type {Map<string, any>} */
  const byKey = new Map()
  for (const item of rows || []) {
    const street = streetNameFromItem(item)
    if (!street) continue
    const postcode = String(
      item?.place?.postcode || item?.postcode || '',
    ).trim()
    const town = String(item?.place?.town || '').trim()
    const key = `${street}|${postcode}`.toLowerCase()
    if (byKey.has(key)) continue
    const label = [street, town, postcode].filter(Boolean).join(', ')
    const place = item?.place
      ? {
          ...item.place,
          houseNumber: '',
          street,
          formattedAddress: label,
        }
      : {
          source: item?.source || 'directory',
          formattedAddress: label,
          houseNumber: '',
          subpremise: '',
          street,
          town,
          postcode,
          country: 'United Kingdom',
          placeId: '',
          lat: null,
          lng: null,
        }
    byKey.set(key, {
      ...item,
      id: `street:${key}`,
      door: '',
      label,
      main: label,
      secondary: '',
      place,
    })
  }
  return [...byKey.values()]
}

function queryLooksLikeAddressLine(text) {
  const value = String(text || '').trim()
  if (!value || isUkPostcodeQuery(value)) return false
  if (/\d/.test(value) && /[A-Za-z]/.test(value)) return true
  return value.split(/\s+/).length >= 2
}

/**
 * Search UK addresses. Same results for quote step 1, admin phone booking, and review.
 *
 * @param {string} query
 * @param {{
 *   sessionToken?: unknown,
 *   ensureSession?: () => Promise<unknown>,
 * }} [options]
 * @returns {Promise<{
 *   results: unknown[],
 *   googleFailed: boolean,
 *   unavailable: boolean,
 *   source: 'directory' | 'google' | 'mapbox' | 'none',
 * }>}
 */
export async function searchUkAddressSuggestions(query, options = {}) {
  const text = String(query || '').trim()
  if (text.length < GOOGLE_ADDRESS_MIN_QUERY) {
    return { results: [], googleFailed: false, unavailable: false, source: 'none' }
  }

  const barePostcode = isUkPostcodeQuery(text)

  if (barePostcode) {
    try {
      const directory = await lookupDirectoryPostcode(text)
      const streets = collapseToStreetSuggestions(directory)
      if (streets.length > 0) {
        return { results: streets, googleFailed: false, unavailable: false, source: 'directory' }
      }
    } catch {
      // Snap / Ideal can fail; keep going with Google or Mapbox.
    }
  }

  let list = []
  let googleFailed = false

  if (hasGoogleMapsKey()) {
    try {
      const token =
        options.sessionToken ||
        (typeof options.ensureSession === 'function'
          ? await options.ensureSession()
          : await createAddressSessionToken())
      const found = await suggestUkPlaces(text, token)
      list = barePostcode ? await withPostcodeStreets(text, found) : found
      if (barePostcode) {
        const streets = collapseToStreetSuggestions(list)
        if (streets.length > 0) list = streets
      }
    } catch {
      googleFailed = true
    }
  }

  const needsMapbox =
    hasMapboxAddressSearch() &&
    (list.length === 0 ||
      (barePostcode && !listHasStreet(list)) ||
      (queryLooksLikeAddressLine(text) && !listHasStreet(list)))

  if (needsMapbox) {
    const mapboxList = await suggestMapboxUkPlaces(text)
    const next = barePostcode ? collapseToStreetSuggestions(mapboxList) : mapboxList
    const use = next.length > 0 ? next : mapboxList
    if (use.length > 0) {
      return { results: use, googleFailed, unavailable: false, source: 'mapbox' }
    }
  }

  if (barePostcode && list.length > 0) {
    const streets = collapseToStreetSuggestions(list)
    if (streets.length > 0) list = streets
  }

  const source = list.length > 0 ? 'google' : 'none'
  const unavailable = list.length === 0 && googleFailed && !hasMapboxAddressSearch()
  return { results: list, googleFailed, unavailable, source }
}

export { GOOGLE_ADDRESS_MIN_QUERY }

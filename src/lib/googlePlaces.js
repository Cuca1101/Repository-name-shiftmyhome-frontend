/**
 * Google Places API (New) via the Maps JavaScript loader.
 * Address search only. Driving routes stay on Mapbox.
 */

const MIN_QUERY_LENGTH = 3
export const ADDRESS_SEARCH_PAUSE_MS = 400

/** Scotland bounds. Bias only — addresses elsewhere in the UK can still be returned. */
const SCOTLAND_BIAS = {
  south: 54.63,
  west: -7.65,
  north: 60.86,
  east: -0.73,
}

const PLACE_FIELDS = ['id', 'formattedAddress', 'addressComponents', 'location']
const ADDRESS_RESULT_TYPES = ['street_address', 'premise', 'subpremise']
const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i

/** @type {Promise<google.maps.PlacesLibrary | Record<string, unknown>> | null} */
let placesLibraryPromise = null

export function hasGoogleMapsKey() {
  return Boolean(String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim())
}

/**
 * Install Google's importLibrary bootstrap once. Does not log the key.
 * @param {string} key
 */
function installMapsBootstrap(key) {
  const maps = window.google?.maps
  if (maps?.importLibrary) return

  const params = { key, v: 'weekly' }
  const callbackQueue = '__ib__'
  const importName = 'importLibrary'
  let loadPromise
  const queuedLibraries = new Set()
  const search = new URLSearchParams()
  const root = window.google || (window.google = {})
  const mapsNs = root.maps || (root.maps = {})

  const load = () =>
    loadPromise ||
    (loadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      search.set('libraries', [...queuedLibraries].join(','))
      for (const name of Object.keys(params)) {
        const wireName = name.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`)
        search.set(wireName, params[name])
      }
      search.set('callback', `google.maps.${callbackQueue}`)
      script.src = `https://maps.googleapis.com/maps/api/js?${search.toString()}`
      script.async = true
      script.onerror = () => reject(new Error('Google Maps could not load.'))
      mapsNs[callbackQueue] = resolve
      document.head.append(script)
    }))

  if (!mapsNs[importName]) {
    mapsNs[importName] = (library, ...rest) => {
      queuedLibraries.add(library)
      return load().then(() => mapsNs[importName](library, ...rest))
    }
  }
}

/**
 * @returns {Promise<Record<string, unknown>>}
 */
export function loadGooglePlaces() {
  if (!hasGoogleMapsKey()) {
    return Promise.reject(new Error('Google Maps API key is not configured.'))
  }
  if (!placesLibraryPromise) {
    placesLibraryPromise = (async () => {
      const key = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()
      installMapsBootstrap(key)
      return window.google.maps.importLibrary('places')
    })().catch((error) => {
      placesLibraryPromise = null
      throw error
    })
  }
  return placesLibraryPromise
}

/**
 * One token per typing session. fetchFields on the chosen place ends the session.
 * @returns {Promise<google.maps.places.AutocompleteSessionToken>}
 */
export async function createAddressSessionToken() {
  const { AutocompleteSessionToken } = await loadGooglePlaces()
  return new AutocompleteSessionToken()
}

/**
 * @param {import('google.maps').places.PlacePrediction | undefined} prediction
 */
export function predictionLabel(prediction) {
  const full = prediction?.text?.text || ''
  if (full) return full
  const main = prediction?.mainText?.text || ''
  const secondary = prediction?.secondaryText?.text || ''
  return [main, secondary].filter(Boolean).join(', ')
}

/**
 * @param {string} input
 * @param {google.maps.places.AutocompleteSessionToken} sessionToken
 */
/**
 * @param {string} query
 * @param {google.maps.places.AutocompleteSessionToken} sessionToken
 * @param {string[] | undefined} includedPrimaryTypes
 */
async function fetchAddressSuggestions(query, sessionToken, includedPrimaryTypes) {
  const { AutocompleteSuggestion } = await loadGooglePlaces()
  const request = {
    input: query,
    sessionToken,
    includedRegionCodes: ['gb'],
    locationBias: SCOTLAND_BIAS,
    language: 'en-GB',
    region: 'gb',
  }
  if (includedPrimaryTypes) request.includedPrimaryTypes = includedPrimaryTypes
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
  return (suggestions || [])
    .map((suggestion) => {
      const prediction = suggestion.placePrediction
      if (!prediction) return null
      const label = predictionLabel(prediction)
      const id = prediction.placeId || label
      if (!label) return null
      return { id, label, prediction }
    })
    .filter(Boolean)
}

/**
 * Postcode-only hits have no door number. Keep street addresses that include one.
 * @param {{ label: string, prediction?: { types?: string[], mainText?: { text?: string } } }} item
 */
function hasHouseNumber(item) {
  const types = item.prediction?.types || []
  if (types.includes('postal_code') && !types.some((type) => ADDRESS_RESULT_TYPES.includes(type))) {
    return false
  }
  const main = item.prediction?.mainText?.text || item.label || ''
  return /\d/.test(main) || types.some((type) => ADDRESS_RESULT_TYPES.includes(type))
}

export async function suggestUkAddresses(input, sessionToken) {
  const query = String(input || '').trim()
  if (query.length < MIN_QUERY_LENGTH || !sessionToken) return []
  const addressed = await fetchAddressSuggestions(query, sessionToken, ADDRESS_RESULT_TYPES)
  const list = addressed.length > 0 ? addressed : await fetchAddressSuggestions(query, sessionToken)
  return list.filter(hasHouseNumber)
}

function isPostalCodeOnly(item) {
  const types = item.prediction?.types || []
  return types.includes('postal_code') && !types.some((type) => type === 'route' || ADDRESS_RESULT_TYPES.includes(type))
}

/**
 * UK suggestions for a postcode, street, or full address.
 * One Autocomplete session token covers every keystroke until a place is selected.
 */
export async function suggestUkPlaces(input, sessionToken) {
  const query = String(input || '').trim()
  if (query.length < MIN_QUERY_LENGTH || !sessionToken) return []
  return fetchAddressSuggestions(query, sessionToken)
}

const STREET_WORD =
  /\b(street|st|road|rd|drive|dr|grove|groves|avenue|ave|lane|ln|close|crescent|cres|place|pl|terrace|way|walk|court|ct|gardens|garden|row|park|hill|view|parade|square|circus|mews|rise|gate|green|yard|wharf|quay|boulevard|highway|path|brae|wynd|loan)\b/i

function suggestionLabel(item) {
  return String(item?.label || item?.prediction?.text?.text || '').trim()
}

function suggestionShowsStreet(item) {
  const types = item?.prediction?.types || []
  if (types.some((type) => type === 'route' || ADDRESS_RESULT_TYPES.includes(type))) return true
  return STREET_WORD.test(suggestionLabel(item))
}

function labelHasRoadAndPostcode(label, road, postcode) {
  const text = String(label || '')
  const compact = text.replace(/\s+/g, '').toLowerCase()
  const wanted = String(postcode || '').replace(/\s+/g, '').toLowerCase()
  const roadText = String(road || '').trim().toLowerCase()
  return Boolean(roadText) && text.toLowerCase().includes(roadText) && compact.includes(wanted)
}

/** Closest named roads. Used only when a postcode result has no street. */
async function nearestRoadNames(lat, lng) {
  const response = await fetch(
    `https://router.project-osrm.org/nearest/v1/driving/${lng},${lat}?number=8`,
  )
  if (!response.ok) return []
  const data = await response.json()
  const names = []
  for (const point of data.waypoints || []) {
    const name = String(point.name || '').trim()
    if (!name || names.some((existing) => existing.toLowerCase() === name.toLowerCase())) continue
    names.push(name)
    if (names.length === 3) break
  }
  return names
}

/**
 * Some postcodes, such as G72 8FN, come back as the town only.
 * The nearest road that Google ties to that postcode is shown instead.
 * @param {string} postcode
 * @param {Array<{ label?: string, prediction?: { types?: string[], text?: { text?: string } } }>} suggestions
 */
export async function withPostcodeStreets(postcode, suggestions) {
  const query = String(postcode || '').trim()
  if (!isUkPostcodeQuery(query) || !Array.isArray(suggestions) || suggestions.length === 0) return suggestions
  if (suggestions.some(suggestionShowsStreet) || !hasGoogleMapsKey()) return suggestions
  try {
    const place = await findUkAddressByText(`${query}, United Kingdom`)
    if (place?.lat == null || place?.lng == null) return suggestions
    const roads = await nearestRoadNames(place.lat, place.lng)
    const matches = []
    for (const road of roads) {
      const token = await createAddressSessionToken()
      const found = await suggestUkPlaces(`${road}, ${query}`, token)
      const hit = found.find((item) => labelHasRoadAndPostcode(suggestionLabel(item), road, query))
      if (!hit) continue
      const label = suggestionLabel(hit).toLowerCase()
      if (matches.some((item) => suggestionLabel(item).toLowerCase() === label)) continue
      matches.push(hit)
    }
    return matches.length > 0 ? matches : suggestions
  } catch {
    return suggestions
  }
}

/** Street matches, including ones with no door number. The form asks for that number. */
export async function suggestUkStreets(input, sessionToken) {
  const query = String(input || '').trim()
  if (query.length < MIN_QUERY_LENGTH || !sessionToken) return []
  const list = await fetchAddressSuggestions(query, sessionToken)
  const streets = list.filter((item) => !isPostalCodeOnly(item))
  return streets.length > 0 ? streets : list
}

export function isUkPostcodeQuery(value) {
  return UK_POSTCODE.test(String(value || '').trim())
}

/**
 * @param {Array<{ longText?: string, shortText?: string, types?: string[] }> | undefined} components
 * @param {string} type
 */
function componentText(components, type) {
  const match = (components || []).find((part) => Array.isArray(part.types) && part.types.includes(type))
  return match?.longText || match?.shortText || ''
}

/**
 * @param {google.maps.places.Place} place
 */
export function parseGooglePlace(place) {
  const components = place?.addressComponents || []
  const location = place?.location
  const lat = typeof location?.lat === 'function' ? location.lat() : location?.lat
  const lng = typeof location?.lng === 'function' ? location.lng() : location?.lng
  return {
    formattedAddress: place?.formattedAddress || '',
    houseNumber: componentText(components, 'street_number'),
    subpremise: componentText(components, 'subpremise'),
    street: componentText(components, 'route'),
    town:
      componentText(components, 'postal_town') ||
      componentText(components, 'locality') ||
      componentText(components, 'administrative_area_level_2'),
    postcode: componentText(components, 'postal_code'),
    country: componentText(components, 'country'),
    placeId: place?.id || '',
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  }
}

/**
 * Ends the autocomplete session (Place.fetchFields).
 * @param {google.maps.places.PlacePrediction} prediction
 */
export async function placeFromPrediction(prediction) {
  const place = prediction.toPlace()
  await place.fetchFields({ fields: PLACE_FIELDS })
  return parseGooglePlace(place)
}

/**
 * Royal Mail rows have the street, but not coordinates. Fill lat/lng without replacing that street.
 * @param {ReturnType<typeof parseGooglePlace> | null | undefined} place
 */
export async function withPlaceCoordinates(place) {
  if (!place || (place.lng != null && place.lat != null)) return place
  const queries = [
    place.formattedAddress,
    [place.houseNumber, place.street, place.town, place.postcode].filter(Boolean).join(', '),
    [place.street, place.postcode].filter(Boolean).join(', '),
  ]
    .map((query) => String(query || '').trim())
    .filter((query, index, all) => query.length >= MIN_QUERY_LENGTH && all.indexOf(query) === index)

  if (hasGoogleMapsKey()) {
    for (const query of queries) {
      try {
        const hit = await findUkAddressByText(query)
        if (hit?.lng == null || hit?.lat == null) continue
        return {
          ...place,
          lng: hit.lng,
          lat: hit.lat,
          placeId: place.placeId || hit.placeId,
          town: place.town || hit.town,
          postcode: place.postcode || hit.postcode,
          street: place.street || hit.street,
          houseNumber: place.houseNumber || hit.houseNumber,
          formattedAddress: place.formattedAddress || hit.formattedAddress,
        }
      } catch {
        // Google Places may be quota-limited; Mapbox fills coordinates below.
      }
    }
  }

  try {
    const { geocodeUkAddressFallback } = await import('./addressSearchFallback.js')
    for (const query of queries) {
      const hit = await geocodeUkAddressFallback(query)
      if (hit?.lng == null || hit?.lat == null) continue
      return {
        ...place,
        lng: hit.lng,
        lat: hit.lat,
        placeId: place.placeId || hit.placeId,
        town: place.town || hit.town,
        postcode: place.postcode || hit.postcode,
        street: place.street || hit.street,
        houseNumber: place.houseNumber || hit.houseNumber,
        formattedAddress: place.formattedAddress || hit.formattedAddress,
      }
    }
  } catch {
    /* Keep the place without coordinates. */
  }
  return place
}

/**
 * Manual fallback when the customer does not pick a suggestion.
 * @param {string} query
 */
export async function findUkAddressByText(query) {
  const text = String(query || '').trim()
  if (text.length < MIN_QUERY_LENGTH || !hasGoogleMapsKey()) return null
  const { Place } = await loadGooglePlaces()
  const { places } = await Place.searchByText({
    textQuery: text,
    fields: PLACE_FIELDS,
    region: 'gb',
    language: 'en-GB',
    locationBias: SCOTLAND_BIAS,
    maxResultCount: 1,
  })
  const place = places?.[0]
  if (!place) return null
  return parseGooglePlace(place)
}

/**
 * Wizard fields cleared when the typed address no longer matches a selected place.
 * @param {'pickup' | 'delivery'} prefix
 */
export function emptyAddressPlacePatch(prefix) {
  return {
    [`${prefix}PlaceId`]: '',
    [`${prefix}HouseNumber`]: '',
    [`${prefix}Street`]: '',
    [`${prefix}Town`]: '',
    [`${prefix}Postcode`]: '',
    [`${prefix}Country`]: '',
  }
}

/**
 * Door number and street first, so the saved line is not only the postcode.
 * @param {ReturnType<typeof parseGooglePlace>} place
 */
export function formatAddressWithHouseNumber(place) {
  const doorNumber = [place.subpremise, place.houseNumber]
    .filter((part, index, all) => part && all.indexOf(part) === index)
    .join(', ')
  const door = [doorNumber, place.street].filter(Boolean).join(' ')
  if (!doorNumber || !door) return place.formattedAddress || door
  const locality = [place.town, place.postcode].filter(Boolean).join(' ')
  return [door, locality].filter(Boolean).join(', ')
}

/**
 * @param {'pickup' | 'delivery'} prefix
 * @param {ReturnType<typeof parseGooglePlace>} place
 * @param {{ keepTypedAddress?: boolean, typedAddress?: string }} [opts]
 */
export function addressPlacePatch(prefix, place, opts = {}) {
  const formatted = opts.keepTypedAddress
    ? opts.typedAddress || place.formattedAddress || ''
    : formatAddressWithHouseNumber(place) || place.formattedAddress || opts.typedAddress || ''
  return {
    [`${prefix}Address`]: opts.keepTypedAddress ? opts.typedAddress || formatted : formatted,
    [`${prefix}Lng`]: place.lng,
    [`${prefix}Lat`]: place.lat,
    [`${prefix}PlaceId`]: place.placeId,
    [`${prefix}HouseNumber`]: place.houseNumber,
    [`${prefix}Street`]: place.street,
    [`${prefix}Town`]: place.town,
    [`${prefix}Postcode`]: place.postcode,
    [`${prefix}Country`]: place.country,
  }
}

export const GOOGLE_ADDRESS_MIN_QUERY = MIN_QUERY_LENGTH

import { isSupabaseConfigured, supabase } from '../supabase'

const TABLE = 'driver_location_history'

const HISTORY_SELECT =
  'id, driver_id, quote_id, assignment_id, latitude, longitude, recorded_at, status, speed, heading, accuracy'

/**
 * @param {Record<string, unknown>} row
 * @returns {{
 *   id: string,
 *   driver_id: string,
 *   quote_id: string,
 *   assignment_id: string,
 *   lng: number,
 *   lat: number,
 *   recorded_at: string,
 *   status: string | null,
 *   speed: number | null,
 *   heading: number | null,
 *   accuracy: number | null,
 * } | null}
 */
function mapHistoryRow(row) {
  const lng = Number(row.longitude)
  const lat = Number(row.latitude)
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null
  const accuracyRaw = row.accuracy != null ? Number(row.accuracy) : null
  return {
    id: row.id != null ? String(row.id) : '',
    driver_id: row.driver_id != null ? String(row.driver_id) : '',
    quote_id: row.quote_id != null ? String(row.quote_id) : '',
    assignment_id: row.assignment_id != null ? String(row.assignment_id) : '',
    lng,
    lat,
    recorded_at: String(row.recorded_at),
    status: row.status != null ? String(row.status) : null,
    speed: row.speed != null && Number.isFinite(Number(row.speed)) ? Number(row.speed) : null,
    heading: row.heading != null && Number.isFinite(Number(row.heading)) ? Number(row.heading) : null,
    accuracy:
      accuracyRaw != null && Number.isFinite(accuracyRaw) && accuracyRaw >= 0 ? accuracyRaw : null,
  }
}

/**
 * @param {string} quoteId
 * @param {{ limit?: number }} [opts]
 */
export async function fetchDriverLocationHistoryForQuote(quoteId, opts = {}) {
  if (!isSupabaseConfigured || !supabase) return []
  const id = String(quoteId || '').trim()
  if (!id) return []

  const limit = opts.limit && opts.limit > 0 ? Math.min(opts.limit, 5000) : 2000

  const { data, error } = await supabase
    .from(TABLE)
    .select(HISTORY_SELECT)
    .eq('quote_id', id)
    .order('recorded_at', { ascending: true })
    .limit(limit)

  if (error) {
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.warn('[driver_location_history] fetch failed', error.message)
    }
    return []
  }

  return (data ?? []).map(mapHistoryRow).filter(Boolean)
}

/**
 * GPS trail for one driver. Omit quoteId to aggregate across all bookings
 * (first job → today). Pass quoteId to scope to a single job.
 * @param {string} driverId
 * @param {string} [quoteId]
 * @param {{ limit?: number, since?: string }} [opts]
 */
export async function fetchDriverLocationHistoryForDriver(driverId, quoteId, opts = {}) {
  if (!isSupabaseConfigured || !supabase) return []
  const did = String(driverId || '').trim()
  if (!did) return []

  const limit = opts.limit && opts.limit > 0 ? Math.min(opts.limit, 8000) : 5000
  const since = opts.since != null ? String(opts.since).trim() : ''

  let query = supabase
    .from(TABLE)
    .select(HISTORY_SELECT)
    .eq('driver_id', did)
    .order('recorded_at', { ascending: true })
    .limit(limit)

  const qid = String(quoteId || '').trim()
  if (qid) query = query.eq('quote_id', qid)
  if (since) query = query.gte('recorded_at', since)

  const { data, error } = await query
  if (error) {
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.warn('[driver_location_history] driver fetch failed', error.message)
    }
    return []
  }

  return (data ?? []).map(mapHistoryRow).filter(Boolean)
}

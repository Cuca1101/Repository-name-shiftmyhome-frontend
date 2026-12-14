/**
 * Admin Edit Booking — load any booking into the wizard, recalculate price, save, notify.
 * Preserves quote_ref, payments, source, and operational workflow fields.
 */
import {
  buildQuoteEmailTemplateParams,
  buildWizardFullSummaryText,
  formatInventoryRowsForEmail,
  formatQuoteBreakdownLines,
  formatWizardArrivalSummary,
  getWizardArrivalTimePayload,
} from './emailQuotePayload'
import { isSupabaseConfigured, supabase } from './supabase'
import { buildQuoteRowFromTemplateParams } from './data/quotesRepository'
import { fetchQuoteByIdForAdmin } from './data/quotesAdminRepository'
import {
  appendWizardSnapshotToDetails,
  extractWizardSnapshotFromDetails,
} from './adminPhoneBookingWizardSnapshot'
import { SERVICE_TYPES } from '../constants/serviceTypes'
import { initialWizardState } from './quoteWizardDefaults'
import { hydrateWizardFromDraft } from './quoteDraftStorage'
import { resolveChargeableTotal } from './adminAgreedPrice'
import {
  adminPhoneBookingFormStateFromQuoteRow,
  collectAdminPhoneBookingFieldErrors,
  readPhoneBookingAttribution,
  resolveAdminPhoneBookingFinalPrice,
} from './adminPhoneBooking'
import { isWizardArrivalValid } from './arrivalWizardValidation'
import { isMoveDateOnOrAfterToday } from './moveDateLocal'
import { quoteIsAdminPhoneBooking } from './adminJobListRules'
import { buildPhoneBookingAttribution } from './phoneBookingAttribution'
import { phoneQuoteFinalTotal } from './phoneQuotePaymentRules'
import {
  buildCustomerFacingBookingSnapshot,
  diffCustomerFacingBooking,
} from './adminEditBookingDiff'
import { parseDetailsKeyValues, parseWizardStructured, mergeDetailSections } from './quoteJobAdminModel'
import { buildAvailableJobInventoryDisplayRows } from './availableJobInventoryDisplay'
import { geocodeAddress } from './mapboxRouteApi'

const QUOTES_TABLE = 'quotes'

function round2(n) {
  return Math.round(Number(n) * 100) / 100
}

/**
 * @param {unknown} inv
 */
function parseInventoryJsonFromQuoteRow(inv) {
  if (!Array.isArray(inv)) return []
  return inv
    .filter((line) => line && typeof line === 'object' && !('summary' in line && Object.keys(line).length === 1))
    .map((line, i) => ({
      lineId: `L-import-${i}-${Date.now()}`,
      catalogId: null,
      name: String(line.name || 'Item'),
      categoryKey: null,
      categoryLabel: String(line.category || 'Imported'),
      quantity: Number(line.quantity) || 1,
      m3: Number(line.m3) || 0.1,
      defaultM3: Number(line.m3) || 0.1,
      mult: Number.isFinite(Number(line.mult)) && Number(line.mult) > 0 ? Number(line.mult) : 1,
      weightType: line.weight_type || 'medium',
      heavyFee: line.heavy_fee ?? line.heavyFee,
      handlingFeeOverride:
        line.handling_fee_override != null && line.handling_fee_override !== ''
          ? Number(line.handling_fee_override)
          : line.handlingFeeOverride ?? null,
      specialStairFeePerFloor:
        line.special_stair_fee_per_floor != null && line.special_stair_fee_per_floor !== ''
          ? Number(line.special_stair_fee_per_floor)
          : line.specialStairFeePerFloor ?? null,
      isCustom: Boolean(line.is_custom),
    }))
}

/**
 * @param {Record<string, unknown>} row
 */
function hydrateInventoryLinesFromQuote(row) {
  const fromJson = parseInventoryJsonFromQuoteRow(row.inventory)
  if (fromJson.length) return fromJson

  const displayRows = buildAvailableJobInventoryDisplayRows(row)
  return displayRows.map((r, i) => {
    const qty = Math.max(1, Number(r.qty) || 1)
    const volRaw = String(r.volume || '').replace(/[^\d.]/g, '')
    const lineVol = Number(volRaw) || 0
    // Display volume is often total line volume (~X m³ line vol); convert to per-unit.
    const m3 = lineVol > 0 ? Math.max(0.01, Math.round((lineVol / qty) * 1000) / 1000) : 0.1
    const name = String(r.name || 'Item').trim() || 'Item'
    // Strip qty markers already reflected in quantity (e.g. "Sofa × 2").
    const cleanName = name.replace(/\s*×\s*\d+\s*$/i, '').trim() || name
    return {
      lineId: `L-display-${i}-${Date.now()}`,
      catalogId: null,
      name: cleanName,
      categoryKey: null,
      categoryLabel: String(r.sizeType && r.sizeType !== '—' ? r.sizeType : 'Imported'),
      quantity: qty,
      m3,
      defaultM3: m3,
      mult: 1,
      weightType: 'medium',
      isCustom: true,
    }
  })
}

function parseFloor(raw) {
  if (raw == null || raw === '' || raw === '—') return null
  const s = String(raw).trim().toLowerCase()
  if (s === 'ground' || s === 'g' || s === '0') return 0
  const n = Number(String(raw).replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Normalize DB move_date (date or timestamptz) to YYYY-MM-DD for <input type="date">. */
function normalizeMoveDateValue(raw) {
  const s = String(raw || '').trim()
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : ''
}

/**
 * Phone-booking style parser often turns inventory `[{summary}]` into a single "Item".
 * Prefer richer display-row hydration whenever the current lines look incomplete.
 * @param {unknown[]} lines
 * @param {unknown[]} hydrated
 */
function shouldReplaceInventoryLines(lines, hydrated) {
  if (!Array.isArray(hydrated) || hydrated.length === 0) return false
  if (!Array.isArray(lines) || lines.length === 0) return true
  if (hydrated.length > lines.length) return true
  if (lines.length === 1) {
    const name = String(lines[0]?.name || '').trim()
    if (!name || /^item$/i.test(name)) return true
    if (name.length > 80 || name.includes('\n') || /[•·●]/.test(name)) return true
  }
  return false
}

function parseLift(raw) {
  if (raw == null || raw === '' || raw === '—') return null
  const s = String(raw).trim().toLowerCase()
  if (s === 'yes' || s === 'y' || s === 'true' || s === '1') return true
  if (s === 'no' || s === 'n' || s === 'false' || s === '0' || s === 'none') return false
  return null
}

function hydrateArrivalFromQuoteRow(row, wizard) {
  const aw = String(row.arrival_window || '').trim()
  const arrivalType = String(row.arrival_type || '').trim()
  const arrivalTime = String(row.arrival_time || '').trim()

  // Incomplete snapshot values like flex_window with empty times used to skip
  // quote columns and then fail Review/Save on Available Jobs edits.
  if (isWizardArrivalValid(wizard)) return wizard

  const next = { ...wizard }
  if (arrivalType === 'exact' || /^exact/i.test(aw) || /\(Exact time\)/i.test(aw)) {
    next.arrivalWindow = 'exact'
    next.exactArrivalTime = arrivalTime || aw.replace(/\s*\(Exact time\)\s*/i, '').trim()
  } else if (/flexible|flex_window/i.test(aw) || (arrivalTime && /[-–—]/.test(arrivalTime))) {
    next.arrivalWindow = 'flex_window'
    const m = (arrivalTime || aw).match(/(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})/)
    if (m) {
      next.flexibleArrivalFrom = m[1]
      next.flexibleArrivalUntil = m[2]
    }
  } else if (/morning/i.test(aw)) {
    next.arrivalWindow = 'morning'
  } else if (/midday/i.test(aw)) {
    next.arrivalWindow = 'midday'
  } else if (/evening|afternoon/i.test(aw)) {
    next.arrivalWindow = 'evening'
  } else if (aw) {
    // Human summary stored in arrival_window (phone booking path)
    if (/08:00|morning/i.test(aw)) next.arrivalWindow = 'morning'
    else if (/12:00|midday/i.test(aw)) next.arrivalWindow = 'midday'
    else if (/16:00|evening/i.test(aw)) next.arrivalWindow = 'evening'
  }
  return next
}

/** Keep "0" and other saved blanks-that-aren't. `||` treats 0 as missing. */
function firstFilled(...values) {
  for (const value of values) {
    if (value == null) continue
    const text = String(value).trim()
    if (!text || text === '—' || text === '-' || text === '–') continue
    return value
  }
  return null
}

function hydrateAccessFromDetails(row, wizard) {
  const details = String(row.details || '')
  const sections = parseWizardStructured(details)
  const kv = parseDetailsKeyValues(details)
  const pickupSec = sections['Pickup property & access'] || {}
  const deliverySec = sections['Delivery property & access'] || {}
  const accessCarry = sections['Access & carry (both ends factored in pricing)'] || {}
  const formAccess = mergeDetailSections(sections, ['Property / access'])
  const sharedLift = formAccess['Lift available (pricing uses same value at both ends in this form)']
  const next = { ...wizard }

  if (next.pickupFloor == null) {
    next.pickupFloor = parseFloor(firstFilled(pickupSec.Floor, pickupSec['Pickup floor'], formAccess['Pickup floor']))
  }
  if (next.deliveryFloor == null) {
    next.deliveryFloor = parseFloor(
      firstFilled(deliverySec.Floor, deliverySec['Delivery floor'], formAccess['Delivery floor']),
    )
  }
  if (next.pickupLift == null) {
    next.pickupLift = parseLift(firstFilled(pickupSec.Lift, pickupSec['Pickup lift'], formAccess['Pickup lift'], sharedLift))
  }
  if (next.deliveryLift == null) {
    next.deliveryLift = parseLift(
      firstFilled(deliverySec.Lift, deliverySec['Delivery lift'], formAccess['Delivery lift'], sharedLift),
    )
  }

  const pickupType = firstFilled(pickupSec['Property type'])
  if (pickupType && (!next.pickupPropertyType || next.pickupPropertyType === 'House')) {
    next.pickupPropertyType = String(pickupType)
  }
  const deliveryType = firstFilled(deliverySec['Property type'])
  if (deliveryType && (!next.deliveryPropertyType || next.deliveryPropertyType === 'House')) {
    next.deliveryPropertyType = String(deliveryType)
  }

  if (!next.parkingDistance || next.parkingDistance === 'standard') {
    const parking = firstFilled(accessCarry['Parking / vehicle access'], accessCarry['Parking'])
    if (parking) {
      const label = String(parking)
      if (/easy|close to door/i.test(label)) next.parkingDistance = 'easy'
      else if (/extended|awkward/i.test(label)) next.parkingDistance = 'long'
      else if (/standard/i.test(label)) next.parkingDistance = 'standard'
    }
    const awkward = firstFilled(
      formAccess['Awkward parking / extended carry'],
      accessCarry['Awkward parking / extended carry'],
    )
    if (awkward && /^yes$/i.test(String(awkward))) next.parkingDistance = 'long'
  }
  if (!next.walkingDistance || next.walkingDistance === 'standard') {
    const walking = firstFilled(accessCarry['Walking distance (van to door)'], accessCarry['Walking'])
    if (walking) {
      const label = String(walking)
      if (/^short\b/i.test(label)) next.walkingDistance = 'short'
      else if (/long walk|courtyard|flats corridor|^long$/i.test(label)) next.walkingDistance = 'long'
      else if (/typical|^standard$/i.test(label)) next.walkingDistance = 'standard'
    }
    const longWalk = firstFilled(accessCarry['Long walk / carry'], formAccess['Long walk / carry'])
    if (longWalk && /^yes$/i.test(String(longWalk))) next.walkingDistance = 'long'
  }

  const flightsRaw = firstFilled(
    accessCarry['Flights of stairs (estimate)'],
    formAccess['Stairs flights (estimate)'],
  )
  if (flightsRaw != null && (next.stairsFlights == null || next.stairsFlights === 0)) {
    const flights = parseFloor(flightsRaw)
    if (flights != null) next.stairsFlights = flights
  }
  if (!next.stairsNotes) {
    const notes = firstFilled(accessCarry['Stairs & access notes'])
    if (notes) next.stairsNotes = String(notes)
  }
  if (!next.heavyNotes) {
    const notes = firstFilled(accessCarry['Heavy / bulky items notes'])
    if (notes) next.heavyNotes = String(notes)
  }
  if (!next.pickupFlatDetails) {
    const notes = firstFilled(kv['Pickup access notes'])
    if (notes) next.pickupFlatDetails = String(notes)
  }
  if (!next.deliveryFlatDetails) {
    const notes = firstFilled(kv['Delivery access notes'])
    if (notes) next.deliveryFlatDetails = String(notes)
  }
  if (!next.specialInstructions) {
    const instr = firstFilled(
      accessCarry['Special instructions'],
      kv['Special instructions'],
      kv['Customer notes'],
      kv['Free-text message'],
      sections['Special instructions']?.Notes,
      sections['Instructions']?.Notes,
      formAccess['Special instructions'],
    )
    if (instr) next.specialInstructions = String(instr)
  }
  return next
}

/**
 * Price shown as the current booking total when opening Edit Booking.
 * Prefer agreed/chargeable total; for fully paid jobs fall back to amount paid.
 * @param {Record<string, unknown>} row
 * @returns {number | null}
 */
export function resolveEditBookingBaselinePrice(row) {
  const chargeable = resolveChargeableTotal(row)
  if (chargeable != null && Number.isFinite(chargeable)) return chargeable
  const paid = Number(row?.amount_paid)
  const status = String(row?.payment_status || '').toLowerCase()
  if ((status === 'paid' || status === 'deposit_paid') && Number.isFinite(paid) && paid > 0) {
    return Math.round(paid * 100) / 100
  }
  return null
}

/**
 * Prefer a meaningful wizard value; otherwise fall back to the quote column.
 * Empty strings / null from an incomplete snapshot must not hide real booking data.
 * @param {unknown} preferred
 * @param {unknown} fallback
 */
function preferFilled(preferred, fallback) {
  const p = preferred == null ? '' : String(preferred).trim()
  if (p && p !== '—') return preferred
  const f = fallback == null ? '' : String(fallback).trim()
  return f ? fallback : preferred
}

/**
 * Fill empty snapshot fields from quote columns (same idea as customer portal hydration).
 * @param {Record<string, unknown>} wizard
 * @param {Record<string, unknown>} row
 */
function fillEmptyWizardFieldsFromQuoteRow(wizard, row) {
  const next = { ...wizard }
  next.fullName = preferFilled(next.fullName, row.full_name)
  next.phone = preferFilled(next.phone, row.phone)
  next.email = preferFilled(next.email, row.email)
  next.pickupAddress = preferFilled(next.pickupAddress, row.pickup_address)
  next.deliveryAddress = preferFilled(next.deliveryAddress, row.delivery_address)
  next.moveDate = preferFilled(next.moveDate, normalizeMoveDateValue(row.move_date))
  if (!(Number(next.distanceMiles) > 0) && Number(row.distance_miles) > 0) {
    next.distanceMiles = Number(row.distance_miles)
  }
  if ((next.crewSize == null || next.crewSize === '') && row.crew_size != null && row.crew_size !== '') {
    next.crewSize = Number(row.crew_size)
  }
  if (!next.vehicleSize && row.vehicle_size) next.vehicleSize = String(row.vehicle_size)
  const pkg = row.service_package_snapshot?.service_package
  if (!next.packageTier && pkg) next.packageTier = String(pkg)
  return next
}

/**
 * Map any quotes row into edit-booking form state (wizard + price mode).
 * Snapshot values win when present; quote columns + details fill anything still empty.
 * @param {Record<string, unknown>} row
 */
export function adminEditBookingFormStateFromQuoteRow(row) {
  const base = adminPhoneBookingFormStateFromQuoteRow(row)
  let wizard = fillEmptyWizardFieldsFromQuoteRow({ ...base.wizard }, row)

  const hydratedInv = hydrateInventoryLinesFromQuote(row)
  if (shouldReplaceInventoryLines(wizard.inventoryLines, hydratedInv)) {
    wizard.inventoryLines = hydratedInv
  }

  // Always fill missing arrival/access from the quote even when a snapshot exists.
  // Incomplete snapshots used to skip this and left the edit form blank.
  wizard = hydrateArrivalFromQuoteRow(row, wizard)
  wizard = hydrateAccessFromDetails(row, wizard)

  // Always normalize calendar date for the date input (timestamptz → YYYY-MM-DD).
  const fromRow = normalizeMoveDateValue(row.move_date)
  const fromWizard = normalizeMoveDateValue(wizard.moveDate)
  wizard.moveDate = fromWizard || fromRow

  const chargeable = resolveEditBookingBaselinePrice(row)

  // Prefer the amount already on the booking (what the customer paid / agreed).
  // Live engine recalculation often differs after inventory re-hydration.
  let useCalculatedPrice = true
  let finalPriceOverride = ''
  if (chargeable != null && Number.isFinite(chargeable)) {
    useCalculatedPrice = false
    finalPriceOverride = chargeable.toFixed(2)
  } else if (base.useCalculatedPrice === false && base.finalPriceOverride) {
    useCalculatedPrice = false
    finalPriceOverride = String(base.finalPriceOverride)
  }

  return {
    ...base,
    wizard: {
      ...initialWizardState(),
      ...hydrateWizardFromDraft(wizard),
      moveDate: normalizeMoveDateValue(wizard.moveDate) || fromRow,
      inventoryLines: Array.isArray(wizard.inventoryLines) ? wizard.inventoryLines : [],
      pickupAddressConfirmed: true,
      deliveryAddressConfirmed: true,
    },
    serviceType:
      base.serviceType ||
      String(row.service_type || row.service || '').trim() ||
      SERVICE_TYPES[0],
    useCalculatedPrice,
    finalPriceOverride,
    baselinePrice: chargeable,
  }
}

/**
 * Same required fields as a new phone booking, except incomplete values that were
 * already on the booking (baseline) must not block unrelated Available Jobs edits.
 * @param {Record<string, unknown>} wizard
 * @param {Record<string, unknown> | null | undefined} baselineWizard
 */
export function collectEditBookingFieldErrors(wizard, baselineWizard) {
  return collectAdminPhoneBookingFieldErrors(wizard, { requireAddressConfirmation: false }).filter(
    (e) => {
      if (e.field === 'moveDate') {
        if (!wizard?.moveDate) return true
        const baselineDate = String(baselineWizard?.moveDate || '').trim()
        const currentDate = String(wizard.moveDate || '').trim()
        if (baselineDate && currentDate === baselineDate && !isMoveDateOnOrAfterToday(currentDate)) {
          return false
        }
        return true
      }

      if (!baselineWizard) return true
      if (e.field === 'pickupFloor' || e.field === 'deliveryFloor') {
        const current = wizard?.[e.field]
        const baseline = baselineWizard?.[e.field]
        if (current == null && baseline == null) return false
        if (current == null || baseline == null) return true
        return Number(current) !== Number(baseline)
      }
      if (e.field === 'distanceMiles') {
        const current = Number(wizard?.distanceMiles) || 0
        const baseline = Number(baselineWizard?.distanceMiles) || 0
        if (!(current > 0) && !(baseline > 0)) return false
        return Math.abs(current - baseline) >= 0.009
      }
      if (e.field === 'arrivalWindow') {
        const sameArrival =
          String(wizard?.arrivalWindow || '') === String(baselineWizard?.arrivalWindow || '') &&
          String(wizard?.exactArrivalTime || '') === String(baselineWizard?.exactArrivalTime || '') &&
          String(wizard?.flexibleArrivalFrom || '') ===
            String(baselineWizard?.flexibleArrivalFrom || '') &&
          String(wizard?.flexibleArrivalUntil || '') ===
            String(baselineWizard?.flexibleArrivalUntil || '')
        return !sameArrival
      }
      return true
    },
  )
}

/**
 * @param {string} quoteId
 */
export async function fetchBookingForAdminEdit(quoteId) {
  const id = String(quoteId || '').trim()
  if (!id) throw new Error('Missing booking id.')
  const row = await fetchQuoteByIdForAdmin(id)
  if (!row) throw new Error('Booking not found.')
  const status = String(row.status || '').toLowerCase()
  if (status === 'cancelled') {
    throw new Error('Cancelled bookings cannot be edited.')
  }
  return {
    id: String(row.id),
    quote_ref: String(row.quote_ref || ''),
    existing: row,
    ...adminEditBookingFormStateFromQuoteRow(row),
  }
}

/**
 * Build the quote update payload from wizard + pricing (does not touch payments / ref / source).
 * @param {{
 *   existing: Record<string, unknown>,
 *   wizard: Record<string, unknown>,
 *   serviceType: string,
 *   breakdown: import('./pricingCalculator.js').PriceBreakdown,
 *   useCalculatedPrice: boolean,
 *   finalPrice: number | null,
 *   finalPriceOverride?: string | number,
 *   overrideReason?: string,
 *   adminNote?: string,
 *   editedBy?: string,
 * }} params
 */
export function buildAdminEditBookingPatch({
  existing,
  wizard,
  serviceType,
  breakdown,
  useCalculatedPrice,
  finalPrice,
  finalPriceOverride = '',
  overrideReason = '',
  adminNote = '',
  editedBy = '',
}) {
  const ref = String(existing.quote_ref || '').trim()
  const fullSummaryText = buildWizardFullSummaryText({
    wizard,
    serviceType,
    quoteRef: ref,
    breakdown,
    photoFileNames: [],
  })

  const invRowsForParams = (wizard.inventoryLines || []).map((l) => ({
    name: l.name,
    quantity: l.quantity,
    volumePerUnitM3: l.m3,
    handlingMultiplier: l.mult ?? 1,
    weightType: l.weightType,
    heavyFee: l.heavyFee,
    appliesHeavyHandlingFee: l.heavyFee,
    handlingFeeOverride: l.handlingFeeOverride ?? null,
    specialStairFeePerFloor: l.specialStairFeePerFloor ?? null,
    isCustom: l.isCustom,
    categoryLabel: l.categoryLabel,
    customSizeBand: l.customSizeBand,
  }))

  // Never wipe real booking fields with blanks from an incomplete edit form.
  const nameForRow = String(wizard.fullName || '').trim() || String(existing.full_name || '').trim()
  const emailForRow = String(wizard.email || '').trim() || String(existing.email || '').trim() || 'booking@shiftmyhome.local'
  const phoneForRow = String(wizard.phone || '').trim() || String(existing.phone || '').trim() || '00000000000'
  const pickupForRow = String(wizard.pickupAddress || '').trim() || String(existing.pickup_address || '').trim()
  const deliveryForRow = String(wizard.deliveryAddress || '').trim() || String(existing.delivery_address || '').trim()
  const moveDateForRow =
    normalizeMoveDateValue(wizard.moveDate) || normalizeMoveDateValue(existing.move_date) || wizard.moveDate

  const templateParams = buildQuoteEmailTemplateParams({
    name: nameForRow,
    email: emailForRow,
    phone: phoneForRow,
    service: serviceType,
    pickup: pickupForRow,
    delivery: deliveryForRow,
    move_date: moveDateForRow,
    quote_ref: ref,
    details: fullSummaryText,
    inventory: formatInventoryRowsForEmail(invRowsForParams),
    pricing: formatQuoteBreakdownLines(breakdown),
    arrival_type: wizard.arrivalWindow === 'exact' ? 'exact' : 'window',
    arrival_time: getWizardArrivalTimePayload(wizard),
  })

  const arrivalSummary = formatWizardArrivalSummary(wizard)
  const arrivalLooksEmpty = !arrivalSummary || arrivalSummary === '—'
  const existingDistance = Number(existing.distance_miles)
  const wizardDistance = Number(wizard.distanceMiles)
  const extras = {
    arrival_window: arrivalLooksEmpty
      ? String(existing.arrival_window || '').trim() || arrivalSummary
      : arrivalSummary,
    distance_miles:
      Number.isFinite(wizardDistance) && wizardDistance > 0
        ? wizardDistance
        : Number.isFinite(existingDistance) && existingDistance > 0
          ? existingDistance
          : 0,
    crew_size: Number(wizard.crewSize) || null,
    vehicle_size: wizard.vehicleSize ? String(wizard.vehicleSize) : null,
  }

  const calculatedTotal = breakdown.estimatedTotal
  const finalTotal = finalPrice ?? calculatedTotal
  const amountPaid = Number(existing.amount_paid)
  const paid = Number.isFinite(amountPaid) && amountPaid > 0 ? round2(amountPaid) : 0
  const remaining =
    finalTotal != null && Number.isFinite(finalTotal) ? Math.max(0, round2(finalTotal - paid)) : null

  // Keep payment amounts/ids untouched, but align status with the new balance.
  let paymentStatus = existing.payment_status
  if (paid > 0 && remaining != null) {
    paymentStatus = remaining <= 0.009 ? 'paid' : 'deposit_paid'
  }

  const { displayDetails, meta: priorMeta } = extractWizardSnapshotFromDetails(String(existing.details || ''))
  let quoteBy = priorMeta?.quoteBy ?? null
  let priceChanges = Array.isArray(priorMeta?.priceChanges) ? priorMeta.priceChanges : []
  if (quoteIsAdminPhoneBooking(existing)) {
    const prior = readPhoneBookingAttribution(existing)
    const nextAttribution = buildPhoneBookingAttribution({
      existingQuoteBy: prior.quoteBy,
      existingChanges: prior.priceChanges,
      actor: editedBy || 'Staff',
      at: new Date().toISOString(),
      previousFinal: phoneQuoteFinalTotal(existing),
      nextFinal: finalTotal,
      reason: useCalculatedPrice ? '' : overrideReason,
    })
    quoteBy = nextAttribution.quoteBy
    priceChanges = nextAttribution.priceChanges
  }
  const latestPriceChange = priceChanges.length ? priceChanges[priceChanges.length - 1] : null
  const staffBits = []
  if (editedBy) staffBits.push(`Last edited by admin (${editedBy}) at ${new Date().toISOString()}`)
  if (!useCalculatedPrice && overrideReason.trim()) {
    staffBits.push(`Price override reason: ${overrideReason.trim()}`)
  }
  if (adminNote.trim()) staffBits.push(`Admin note: ${adminNote.trim()}`)

  // Strip prior "Admin note:" / edit audit lines from display body when rebuilding.
  const priorBody = displayDetails
    .split('\n')
    .filter((line) => {
      const t = line.trim()
      if (/^Last edited by admin/i.test(t)) return false
      if (/^Price override reason:/i.test(t)) return false
      if (/^Admin note:/i.test(t)) return false
      return true
    })
    .join('\n')
    .trim()

  const keepInternal =
    priorBody &&
    !priorBody.includes('— Service —') &&
    !priorBody.includes('Preferred arrival:')
      ? priorBody
      : ''

  const detailsBody = [staffBits.join('\n'), keepInternal, fullSummaryText].filter(Boolean).join('\n\n')
  const details = appendWizardSnapshotToDetails(detailsBody, {
    wizard,
    serviceType,
    useCalculatedPrice,
    finalPriceOverride: String(finalPriceOverride ?? ''),
    overrideReason,
    adminNote,
    quoteBy,
    priceChanges,
  })

  const inventoryJson = (wizard.inventoryLines || []).map((l) => {
    const multRaw = Number(l.mult)
    return {
      name: l.name,
      quantity: l.quantity,
      m3: l.m3,
      mult: Number.isFinite(multRaw) && multRaw > 0 ? multRaw : 1,
      weight_type: l.weightType,
      is_custom: Boolean(l.isCustom),
      category: l.categoryLabel,
      handling_fee_override: l.handlingFeeOverride ?? null,
      special_stair_fee_per_floor: l.specialStairFeePerFloor ?? null,
    }
  })
  const existingInventory = Array.isArray(existing.inventory) ? existing.inventory : []
  const inventoryForSave = inventoryJson.length ? inventoryJson : existingInventory

  const built = buildQuoteRowFromTemplateParams(templateParams, extras, {
    quote_ref: ref,
    status: existing.status || 'Booked',
    estimated_total: calculatedTotal,
    remaining_balance: remaining,
    calculated_total: calculatedTotal,
    agreed_price:
      !useCalculatedPrice &&
      calculatedTotal != null &&
      finalTotal != null &&
      Math.abs(calculatedTotal - finalTotal) > 0.009
        ? finalTotal
        : null,
    price_override_reason: quoteIsAdminPhoneBooking(existing)
      ? latestPriceChange?.reason || null
      : !useCalculatedPrice && overrideReason.trim()
        ? overrideReason.trim()
        : null,
    price_override_by: quoteIsAdminPhoneBooking(existing)
      ? latestPriceChange?.by || null
      : !useCalculatedPrice &&
          calculatedTotal != null &&
          finalTotal != null &&
          Math.abs(calculatedTotal - finalTotal) > 0.009
        ? editedBy || 'admin'
        : null,
    price_override_at: quoteIsAdminPhoneBooking(existing)
      ? latestPriceChange?.at || null
      : !useCalculatedPrice &&
          calculatedTotal != null &&
          finalTotal != null &&
          Math.abs(calculatedTotal - finalTotal) > 0.009
        ? new Date().toISOString()
        : null,
    details,
    inventory: inventoryForSave,
    pricing: formatQuoteBreakdownLines(breakdown),
  })

  const arrivalTimePayload = getWizardArrivalTimePayload(wizard)
  // Preserve payment truth, booking reference, source, and workflow.
  return {
    full_name: built.full_name,
    email: built.email,
    phone: built.phone,
    service: built.service,
    service_type: built.service_type,
    pickup_address: built.pickup_address,
    delivery_address: built.delivery_address,
    move_date: built.move_date,
    arrival_window: extras.arrival_window || existing.arrival_window || built.arrival_window,
    arrival_type: arrivalTimePayload
      ? built.arrival_type
      : existing.arrival_type || built.arrival_type,
    arrival_time: arrivalTimePayload || existing.arrival_time || built.arrival_time,
    distance_miles: extras.distance_miles,
    crew_size: built.crew_size,
    vehicle_size: built.vehicle_size,
    details: built.details,
    pricing: built.pricing,
    inventory: built.inventory,
    inventory_text: built.inventory_text,
    estimated_total: built.estimated_total,
    calculated_total: built.calculated_total,
    agreed_price: built.agreed_price,
    remaining_balance: remaining,
    price_override_reason: built.price_override_reason,
    price_override_by: built.price_override_by,
    price_override_at: built.price_override_at,
    quote_ref: existing.quote_ref,
    source: existing.source,
    payment_status: paymentStatus,
    payment_type: existing.payment_type,
    amount_paid: existing.amount_paid,
    paid_at: existing.paid_at,
    operational_status: existing.operational_status,
    status: existing.status,
  }
}

/**
 * Compare baseline vs current wizard for the confirm step / email.
 */
export function computeAdminEditBookingChanges({
  baselineWizard,
  baselinePrice,
  baselineServiceType,
  wizard,
  serviceType,
  finalPrice,
}) {
  const before = buildCustomerFacingBookingSnapshot(baselineWizard, {
    price: baselinePrice,
    serviceType: baselineServiceType,
  })
  const after = buildCustomerFacingBookingSnapshot(wizard, {
    price: finalPrice,
    serviceType,
  })
  return diffCustomerFacingBooking(before, after)
}

function normalAddress(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function britainPoint(lat, lng) {
  const latitude = Number(lat)
  const longitude = Number(lng)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < 49 || latitude > 61.2 || longitude < -11 || longitude > 2.2) return null
  return { lat: latitude, lng: longitude }
}

function metresApart(a, b) {
  const earth = 6371000
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** New coordinates for an edited address. Returns null when the address text is unchanged. */
async function pinForChangedAddress(existingAddress, nextAddress, existingLat, existingLng, wizardLat, wizardLng, token) {
  if (normalAddress(existingAddress) === normalAddress(nextAddress)) return null
  const fromWizard = britainPoint(wizardLat, wizardLng)
  const previous = britainPoint(existingLat, existingLng)
  if (fromWizard && (!previous || metresApart(fromWizard, previous) > 80)) return fromWizard
  if (!token || !String(nextAddress || '').trim()) return null
  const hit = await geocodeAddress(String(nextAddress), token)
  return hit ? britainPoint(hit.lat, hit.lng) : null
}

/**
 * @param {Parameters<typeof buildAdminEditBookingPatch>[0] & { quoteId: string }} form
 */
export async function updateAdminBookingFromWizard(form) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured.')
  }
  const quoteId = String(form.quoteId || '').trim()
  if (!quoteId) throw new Error('Missing booking id.')

  const existing = form.existing || (await fetchQuoteByIdForAdmin(quoteId))
  if (!existing) throw new Error('Booking not found.')
  if (String(existing.status || '').toLowerCase() === 'cancelled') {
    throw new Error('Cancelled bookings cannot be edited.')
  }

  const priceResolution = resolveAdminPhoneBookingFinalPrice(form.breakdown, {
    useCalculatedPrice: form.useCalculatedPrice,
    finalPriceOverride: form.finalPriceOverride,
  })
  if (priceResolution.invalid) {
    throw new Error('Enter a valid final price override, or use the calculated price.')
  }

  const finalPrice = form.finalPrice ?? priceResolution.final
  const diff = computeAdminEditBookingChanges({
    baselineWizard: form.baselineWizard,
    baselinePrice: form.baselinePrice,
    baselineServiceType: form.baselineServiceType,
    wizard: form.wizard,
    serviceType: form.serviceType,
    finalPrice,
  })
  if (!diff.hasChanges) {
    throw new Error('No changes to save.')
  }

  const patch = buildAdminEditBookingPatch({
    existing,
    wizard: form.wizard,
    serviceType: form.serviceType,
    breakdown: form.breakdown,
    useCalculatedPrice: form.useCalculatedPrice,
    finalPrice,
    finalPriceOverride: form.finalPriceOverride,
    overrideReason: form.overrideReason || '',
    adminNote: form.adminNote || '',
    editedBy: form.editedBy || '',
  })

  const mapToken = String(import.meta.env.VITE_MAPBOX_TOKEN || '').trim()
  const pickupPin = await pinForChangedAddress(
    existing.pickup_address,
    patch.pickup_address,
    existing.pickup_lat,
    existing.pickup_lng,
    form.wizard?.pickupLat,
    form.wizard?.pickupLng,
    mapToken,
  )
  const deliveryPin = await pinForChangedAddress(
    existing.delivery_address,
    patch.delivery_address,
    existing.delivery_lat,
    existing.delivery_lng,
    form.wizard?.deliveryLat,
    form.wizard?.deliveryLng,
    mapToken,
  )
  if (pickupPin) {
    patch.pickup_lat = pickupPin.lat
    patch.pickup_lng = pickupPin.lng
  }
  if (deliveryPin) {
    patch.delivery_lat = deliveryPin.lat
    patch.delivery_lng = deliveryPin.lng
  }

  const { data, error } = await supabase
    .from(QUOTES_TABLE)
    .update(patch)
    .eq('id', quoteId)
    .select('id, quote_ref, email, full_name')
    .single()

  if (error) throw new Error(error.message || 'Could not update booking.')

  const changeSetId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `edit-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

  return {
    id: String(data.id),
    quote_ref: String(data.quote_ref),
    email: String(data.email || ''),
    full_name: String(data.full_name || ''),
    changes: diff.changes,
    changeSetId,
  }
}

/**
 * Send (or retry) the customer booking-updated email for a saved change set.
 * Idempotent per changeSetId — already-sent notifications are not duplicated.
 * @param {{
 *   quoteId: string,
 *   changeSetId: string,
 *   changes: Array<{ label: string, previous: string, next: string, kind?: string }>,
 *   quoteRef?: string,
 * }} params
 */
export async function sendBookingUpdatedCustomerEmail(params) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured.')
  }
  const quoteId = String(params.quoteId || '').trim()
  const changeSetId = String(params.changeSetId || '').trim()
  if (!quoteId || !changeSetId) throw new Error('Missing booking or change set id.')
  if (!Array.isArray(params.changes) || params.changes.length === 0) {
    throw new Error('No changes to notify.')
  }

  const { data, error } = await supabase.functions.invoke('notify-booking-updated', {
    body: {
      quote_id: quoteId,
      change_set_id: changeSetId,
      changes: params.changes,
      quote_ref: params.quoteRef || '',
    },
  })

  // Non-2xx responses often put JSON on error.context; prefer that over a generic FunctionsHttpError.
  let payload = data
  if ((!payload || typeof payload !== 'object') && error) {
    try {
      const ctx = /** @type {{ context?: Response } | undefined} */ (error)?.context
      if (ctx && typeof ctx.json === 'function') {
        payload = await ctx.json()
      }
    } catch {
      /* ignore */
    }
  }

  if (payload && payload.ok === false && !payload.skipped) {
    throw new Error(payload.error || payload.message || 'Could not send customer email.')
  }
  if (payload && (payload.ok === true || payload.skipped)) {
    return payload
  }
  if (error) throw new Error(error.message || 'Could not send customer email.')
  return payload
}

import assert from 'node:assert/strict'
import { register } from 'node:module'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

register('./esm-extension-loader.mjs', pathToFileURL('./scripts/'))

const {
  adminEditBookingFormStateFromQuoteRow,
  buildAdminEditBookingPatch,
  collectEditBookingFieldErrors,
} = await import('../adminEditBooking.js')
const { SNAPSHOT_START, SNAPSHOT_END } = await import('../adminPhoneBookingWizardSnapshot.js')

test('edit booking hydrates empty snapshot fields from quote columns', () => {
  const incompleteSnapshot = JSON.stringify({
    v: 1,
    wizard: {
      fullName: '',
      phone: '',
      email: '',
      pickupAddress: '',
      deliveryAddress: '',
      moveDate: '',
      inventoryLines: [],
    },
    serviceType: 'House Move',
    useCalculatedPrice: false,
    finalPriceOverride: '450.00',
  })

  const row = {
    id: 'q1',
    quote_ref: 'SMH-TEST-1',
    full_name: 'Shannon Example',
    phone: '07700900123',
    email: 'shannon@example.com',
    pickup_address: '10 High Street, London',
    delivery_address: '22 Park Road, Manchester',
    move_date: '2026-04-15T00:00:00.000Z',
    distance_miles: 180,
    crew_size: 3,
    vehicle_size: 'Luton',
    service_type: 'House Move',
    status: 'Booked',
    estimated_total: 450,
    agreed_price: 450,
    amount_paid: 100,
    payment_status: 'deposit_paid',
    inventory: [{ name: 'Sofa', quantity: 1, m3: 2 }],
    details: `Some notes\n\n${SNAPSHOT_START}\n${incompleteSnapshot}\n${SNAPSHOT_END}`,
    arrival_window: '09:00–12:00',
    arrival_type: 'window',
  }

  const state = adminEditBookingFormStateFromQuoteRow(row)
  assert.equal(String(state.wizard.fullName).trim(), 'Shannon Example')
  assert.equal(String(state.wizard.phone).trim(), '07700900123')
  assert.equal(String(state.wizard.email).trim(), 'shannon@example.com')
  assert.equal(String(state.wizard.pickupAddress).trim(), '10 High Street, London')
  assert.equal(String(state.wizard.deliveryAddress).trim(), '22 Park Road, Manchester')
  assert.equal(String(state.wizard.moveDate).slice(0, 10), '2026-04-15')
  assert.ok(Array.isArray(state.wizard.inventoryLines) && state.wizard.inventoryLines.length >= 1)
})

test('edit booking save keeps existing contact/addresses/inventory when wizard blanks them', () => {
  const existing = {
    id: 'q2',
    quote_ref: 'SMH-TEST-2',
    full_name: 'Alex Customer',
    phone: '07111222333',
    email: 'alex@example.com',
    pickup_address: '1 Pickup Lane',
    delivery_address: '2 Delivery Ave',
    move_date: '2026-05-01',
    status: 'Booked',
    source: 'website',
    payment_status: 'deposit_paid',
    payment_type: 'card',
    amount_paid: 50,
    paid_at: '2026-03-01T10:00:00.000Z',
    operational_status: 'available',
    inventory: [{ name: 'Bed', quantity: 1, m3: 1.5 }],
    details: 'Preferred arrival: morning',
  }

  const blankWizard = {
    fullName: '',
    phone: '',
    email: '',
    pickupAddress: '',
    deliveryAddress: '',
    moveDate: '',
    arrivalWindow: 'morning',
    distanceMiles: 10,
    crewSize: 2,
    vehicleSize: '',
    inventoryLines: [],
  }

  const patch = buildAdminEditBookingPatch({
    existing,
    wizard: blankWizard,
    serviceType: 'House Move',
    breakdown: {
      estimatedTotal: 400,
      serviceBasePrice: 0,
      crewStartingPrice: 0,
      distancePrice: 50,
      volumePrice: 350,
      totalCubicMetres: 1.5,
      accessLines: [],
      extrasLines: [],
      surchargeLines: [],
      discountLines: [],
      minimumApplied: 0,
    },
    useCalculatedPrice: false,
    finalPrice: 400,
    finalPriceOverride: '400.00',
    overrideReason: '',
    adminNote: '',
    editedBy: 'tester',
  })

  assert.equal(patch.full_name, 'Alex Customer')
  assert.equal(patch.phone, '07111222333')
  assert.equal(patch.email, 'alex@example.com')
  assert.equal(patch.pickup_address, '1 Pickup Lane')
  assert.equal(patch.delivery_address, '2 Delivery Ave')
  assert.ok(Array.isArray(patch.inventory) && patch.inventory.length === 1)
  assert.equal(patch.inventory[0].name, 'Bed')
  assert.equal(patch.quote_ref, 'SMH-TEST-2')
  assert.equal(patch.amount_paid, 50)
})

test('edit booking review allows unchanged incomplete floors and distance', () => {
  const baseline = {
    fullName: 'Alex Customer',
    phone: '07111222333',
    email: 'alex@example.com',
    pickupAddress: '1 Pickup Lane',
    deliveryAddress: '2 Delivery Ave',
    moveDate: '2026-12-20',
    arrivalWindow: 'flex_window',
    flexibleArrivalFrom: '08:00',
    flexibleArrivalUntil: '12:00',
    pickupFloor: null,
    deliveryFloor: null,
    distanceMiles: 0,
    crewSize: 2,
    inventoryLines: [{ lineId: '1', name: 'Bed', quantity: 1, m3: 1.5 }],
  }
  const edited = {
    ...baseline,
    phone: '07999888777',
  }
  const errors = collectEditBookingFieldErrors(edited, baseline)
  assert.equal(
    errors.length,
    0,
    `expected no blockers, got ${errors.map((e) => e.message).join('; ')}`,
  )
})

test('edit booking review still requires floors when admin clears a filled floor', () => {
  const baseline = {
    fullName: 'Alex Customer',
    phone: '07111222333',
    email: 'alex@example.com',
    pickupAddress: '1 Pickup Lane',
    deliveryAddress: '2 Delivery Ave',
    moveDate: '2026-12-20',
    arrivalWindow: 'flex_window',
    flexibleArrivalFrom: '08:00',
    flexibleArrivalUntil: '12:00',
    pickupFloor: 1,
    deliveryFloor: 0,
    distanceMiles: 12,
    crewSize: 2,
    inventoryLines: [{ lineId: '1', name: 'Bed', quantity: 1, m3: 1.5 }],
  }
  const edited = { ...baseline, pickupFloor: null }
  const errors = collectEditBookingFieldErrors(edited, baseline)
  assert.ok(errors.some((e) => e.field === 'pickupFloor'))
})

test('edit booking hydrates arrival from quote when snapshot times are empty', () => {
  const incompleteSnapshot = JSON.stringify({
    v: 1,
    wizard: {
      fullName: 'Shannon Example',
      phone: '07700900123',
      email: 'shannon@example.com',
      pickupAddress: '10 High Street, London',
      deliveryAddress: '22 Park Road, Manchester',
      moveDate: '2026-04-15',
      arrivalWindow: 'flex_window',
      flexibleArrivalFrom: '',
      flexibleArrivalUntil: '',
      inventoryLines: [{ lineId: '1', name: 'Sofa', quantity: 1, m3: 2 }],
      distanceMiles: 180,
      crewSize: 3,
    },
    serviceType: 'House Move',
    useCalculatedPrice: false,
    finalPriceOverride: '450.00',
  })

  const row = {
    id: 'q3',
    quote_ref: 'SMH-TEST-3',
    full_name: 'Shannon Example',
    phone: '07700900123',
    email: 'shannon@example.com',
    pickup_address: '10 High Street, London',
    delivery_address: '22 Park Road, Manchester',
    move_date: '2026-04-15T00:00:00.000Z',
    distance_miles: 180,
    crew_size: 3,
    status: 'Booked',
    estimated_total: 450,
    agreed_price: 450,
    amount_paid: 100,
    payment_status: 'deposit_paid',
    inventory: [{ name: 'Sofa', quantity: 1, m3: 2 }],
    details: `${SNAPSHOT_START}\n${incompleteSnapshot}\n${SNAPSHOT_END}`,
    arrival_window: 'Flexible window · 09:00–12:00',
    arrival_type: 'window',
    arrival_time: '09:00–12:00',
  }

  const state = adminEditBookingFormStateFromQuoteRow(row)
  assert.equal(state.wizard.arrivalWindow, 'flex_window')
  assert.equal(state.wizard.flexibleArrivalFrom, '09:00')
  assert.equal(state.wizard.flexibleArrivalUntil, '12:00')
})

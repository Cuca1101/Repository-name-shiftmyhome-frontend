import assert from 'node:assert/strict'
import { register } from 'node:module'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

register('./esm-extension-loader.mjs', pathToFileURL('./scripts/'))

const {
  adminEditBookingFormStateFromQuoteRow,
  buildAdminEditBookingPatch,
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

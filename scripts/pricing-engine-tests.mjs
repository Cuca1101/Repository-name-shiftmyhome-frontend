/**
 * Pricing engine regression tests (Node — no Vite).
 * Run: npm run test:pricing
 *
 * Covers anti-stacking rules, floors-only minimums, volume-band-on-volume-only,
 * small-job calibration (weekday floor, then Saturday % on top), and larger-job scaling.
 */
import { pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')

async function loadSrc(relPath) {
  return import(pathToFileURL(join(root, 'src', relPath)).href)
}

const { calculateQuote, sumInventoryVolume } = await loadSrc('lib/pricingCalculator.js')
const { getDefaultPricingSettings } = await loadSrc('lib/defaultPricingSettings.js')
const { verifyBreakdownReconcilesWithTotal } = await loadSrc('lib/pricingBreakdownDisplay.js')
const { calculateExtraItemsCharge } = await loadSrc('lib/extraChargePricing.js')
const { lineItemAppliesHeavyHandlingFee } = await loadSrc('lib/inventoryPricing.js')
const { getQuoteCrewRestrictions, getMinimumCrewForQuote } = await loadSrc('lib/crewPricingRules.js')

let failed = 0
function assert(cond, msg) {
  if (!cond) {
    failed += 1
    console.error('FAIL:', msg)
  } else {
    console.log('OK:', msg)
  }
}

function approx(n, target, tol, label) {
  const ok = Math.abs(Number(n) - target) <= tol
  assert(ok, `${label}: got £${Number(n).toFixed(2)}, expected ~£${target} (±${tol})`)
}

const settings = getDefaultPricingSettings()

const FRIDGE = [
  {
    name: 'Fridge freezer',
    quantity: 1,
    volumePerUnitM3: 0.95,
    handlingMultiplier: 1.15,
    weightType: 'heavy',
    heavyFee: false,
  },
]

const baseAccess = {
  pickupFloor: 0,
  deliveryFloor: 0,
  longWalk: false,
  parking: false,
  stairsFlights: 0,
}

function quote(partial) {
  return calculateQuote(settings, {
    serviceType: 'Man with Van',
    access: baseAccess,
    extras: {},
    lineItems: FRIDGE,
    ...partial,
  })
}

console.log('\n=== Volume / heavy stacking guards ===')
assert(sumInventoryVolume(FRIDGE) === 0.95, 'raw volume is 0.95 m³ (no ×1.15 inflation)')
assert(lineItemAppliesHeavyHandlingFee(FRIDGE[0]) === false, 'standard fridge does not get specialist heavy fee')
assert(
  lineItemAppliesHeavyHandlingFee({
    weightType: 'heavy',
    name: 'American fridge',
    heavyFee: true,
  }) === true,
  'items marked heavy fee / weight Heavy get specialist heavy fee',
)
assert(
  lineItemAppliesHeavyHandlingFee({
    weightType: 'heavy',
    name: 'Library heavy item',
  }) === true,
  'Items Library weight Heavy charges specialist fee',
)
assert(
  lineItemAppliesHeavyHandlingFee({
    weightType: 'large',
    name: 'Awkward but not specialist',
  }) === false,
  'Large weight does not charge specialist fee',
)
assert(
  getQuoteCrewRestrictions({ heavyItemCount: 1 }).oneManAllowed === true,
  'heavy items do not block 1-man selection',
)
assert(getMinimumCrewForQuote('Man with Van', 1) === 1, 'heavy items do not force pricing crew')

const henryWeekday = quote({
  distanceMiles: 6.3,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: FRIDGE,
})
assert(
  !henryWeekday.accessLines.some((l) => /heavy/i.test(l.label)),
  'Henry Gibbs fridge: no heavy fee line',
)
assert(henryWeekday.fuelSurchargeAmount === 0, 'fuel off by default')
assert(
  henryWeekday.volumeMultiplier > 1 && henryWeekday.volumeMultiplier < 1.1,
  `small job uses smooth 0–3→3–8 mult (got ×${henryWeekday.volumeMultiplier})`,
)
assert(henryWeekday.volumeScalingAmount > 0, 'smooth volume uplift is applied on inventory £ only')

console.log('\n=== Scenario board (defaults) ===')
/** A */ const A = quote({
  distanceMiles: 5,
  crewSize: 1,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Box', quantity: 1, volumePerUnitM3: 1, weightType: 'medium', handlingMultiplier: 1 }],
})
/** B */ const B = quote({ distanceMiles: 6.3, crewSize: 2, moveDate: '2026-09-18', lineItems: FRIDGE })
/** C */ const C = quote({ distanceMiles: 6.3, crewSize: 2, moveDate: '2026-09-19', lineItems: FRIDGE })
/** D */ const D = quote({
  distanceMiles: 10,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 5, weightType: 'large', handlingMultiplier: 1 }],
})
/** E */ const E = quote({
  distanceMiles: 20,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 10, weightType: 'large', handlingMultiplier: 1 }],
})
/** F */ const F = quote({
  distanceMiles: 50,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 20, weightType: 'large', handlingMultiplier: 1 }],
})

console.log(
  JSON.stringify(
    {
      A: A.estimatedTotal,
      B: B.estimatedTotal,
      C: C.estimatedTotal,
      D: D.estimatedTotal,
      E: E.estimatedTotal,
      F: F.estimatedTotal,
    },
    null,
    2,
  ),
)

approx(A.estimatedTotal, 55, 20, 'A 1 m³ / 5 mi / 1 man / weekday')
approx(B.estimatedTotal, 65, 5, 'B fridge / 6.3 mi / 2 men / weekday')
const saturdayOnFloor = Math.round(B.estimatedTotal * (1 + settings.saturdaySurchargePercent / 100) * 100) / 100
approx(C.estimatedTotal, saturdayOnFloor, 0.02, 'C Saturday is weekday total plus Saturday %')
assert(D.estimatedTotal > B.estimatedTotal, 'D 5 m³ / 10 mi > small job B')
assert(E.estimatedTotal > D.estimatedTotal, 'E 10 m³ / 20 mi > D')
assert(F.estimatedTotal > E.estimatedTotal, 'F 20 m³ / 50 mi > E')
assert(C.estimatedTotal > B.estimatedTotal, 'Saturday price is higher than the same weekday job')
assert(C.surchargeLines.length === 1, 'Saturday surcharge applied once')
assert(B.surchargeLines.length === 0, 'weekday has no weekend surcharge')
assert(C.minimumApplied > 0 && B.minimumApplied > 0, 'small MWV jobs sit on the 2-man floor before peak %')

console.log('\n=== Henry Gibbs original quote ===')
console.log('OLD PRICE: £142.31')
console.log(`NEW PRICE: £${C.estimatedTotal.toFixed(2)}`)
approx(C.estimatedTotal, saturdayOnFloor, 0.02, 'Henry Gibbs Saturday replay includes Saturday %')

const sundayJob = quote({ distanceMiles: 6.3, crewSize: 2, moveDate: '2026-09-20', lineItems: FRIDGE })
const sundayOnFloor = Math.round(B.estimatedTotal * (1 + settings.sundaySurchargePercent / 100) * 100) / 100
approx(sundayJob.estimatedTotal, sundayOnFloor, 0.02, 'Sunday is weekday total plus Sunday %')
assert(sundayJob.estimatedTotal !== C.estimatedTotal, 'Sunday price differs from Saturday')

const bankHolidayJob = quote({ distanceMiles: 6.3, crewSize: 2, moveDate: '2026-11-30', lineItems: FRIDGE })
const bankOnFloor = Math.round(B.estimatedTotal * (1 + settings.bankHolidaySurchargePercent / 100) * 100) / 100
approx(bankHolidayJob.estimatedTotal, bankOnFloor, 0.02, 'St Andrew’s Day uses bank holiday % not weekday price')
assert(
  bankHolidayJob.surchargeLines.some((l) => /bank holiday/i.test(l.label)),
  'bank holiday surcharge line present',
)
assert(
  !bankHolidayJob.surchargeLines.some((l) => /saturday|sunday|weekend/i.test(l.label)),
  'bank holiday replaces weekend surcharge',
)

console.log('\n=== Floors only (minimums never added) ===')
const tiny = quote({
  distanceMiles: 0.5,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Box', quantity: 1, volumePerUnitM3: 0.1, weightType: 'small', handlingMultiplier: 1 }],
})
assert(tiny.estimatedTotal === Math.max(tiny.scaledSubtotal, tiny.minimumBaseThreshold, tiny.minimumJobPrice), 'final is max(subtotal, floors)')
assert(
  tiny.estimatedTotal < tiny.scaledSubtotal + tiny.minimumJobPrice - 0.01 || tiny.minimumApplied > 0,
  'crew job minimum acts as floor uplift only when needed',
)
assert(tiny.serviceBasePrice === 0, 'default Man with Van starting price is £0')
assert(
  Math.abs(
    tiny.subtotalBeforeSurcharges -
      (tiny.serviceBasePrice + tiny.distancePrice + tiny.volumePrice + tiny.accessTotal + tiny.extrasTotal),
  ) < 0.02,
  'subtotal includes the service starting price',
)

console.log('\n=== Starting price is added, then the rest ===')
const startSettings = {
  ...settings,
  basePriceByService: { ...settings.basePriceByService, 'Man with Van': 20 },
}
function quoteWithStart(partial) {
  return calculateQuote(startSettings, {
    serviceType: 'Man with Van',
    access: baseAccess,
    extras: {},
    lineItems: FRIDGE,
    ...partial,
  })
}
const aboveFloor = quote({
  distanceMiles: 10,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 5, weightType: 'large', handlingMultiplier: 1 }],
})
const aboveFloorPlusStart = quoteWithStart({
  distanceMiles: 10,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 5, weightType: 'large', handlingMultiplier: 1 }],
})
assert(aboveFloorPlusStart.serviceBasePrice === 20, '£20 starting price is read for Man with Van')
assert(
  Math.abs(aboveFloorPlusStart.estimatedTotal - (aboveFloor.estimatedTotal + 20)) < 0.02,
  '£20 is added on top when the quote is already above the crew minimum',
)
assert(aboveFloorPlusStart.crewSizeUsedInPricing === 2, '2-man job still prices as 2 men')
assert(
  aboveFloorPlusStart.serviceBasePrice === 20,
  'starting price is once per job, not × crew size',
)
const belowFloor = quoteWithStart({
  distanceMiles: 0.5,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Box', quantity: 1, volumePerUnitM3: 0.1, weightType: 'small', handlingMultiplier: 1 }],
})
assert(
  belowFloor.estimatedTotal === settings.minimumJobPriceTwoMen,
  'crew job minimum still wins when starting price plus the rest is lower',
)
assert(
  Math.abs(
    aboveFloorPlusStart.subtotalBeforeSurcharges -
      (20 +
        aboveFloorPlusStart.distancePrice +
        aboveFloorPlusStart.volumePrice +
        aboveFloorPlusStart.accessTotal +
        aboveFloorPlusStart.extrasTotal),
  ) < 0.02,
  'subtotal is £20 plus mileage, volume, access, and labour',
)

console.log('\n=== Crew starting price is added, then the minimum still floors ===')
const crewBaseSettings = { ...settings, oneManLabourDiscountPercent: 0 }
const crewStart = {
  ...crewBaseSettings,
  crewStartingPriceOneMan: 20,
  crewStartingPriceTwoMen: 20,
}
const oneManBase = calculateQuote(crewBaseSettings, {
  serviceType: 'Man with Van',
  distanceMiles: 10,
  crewSize: 1,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 5, weightType: 'large', handlingMultiplier: 1 }],
  access: baseAccess,
  extras: {},
})
const oneManPlus = calculateQuote(crewStart, {
  serviceType: 'Man with Van',
  distanceMiles: 10,
  crewSize: 1,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 5, weightType: 'large', handlingMultiplier: 1 }],
  access: baseAccess,
  extras: {},
})
assert(oneManPlus.crewStartingPrice === 20, '1 man starting price is £20')
assert(
  Math.abs(oneManPlus.estimatedTotal - (oneManBase.estimatedTotal + 20)) < 0.05,
  '1 man quote rises by £20 when it is already above the minimum',
)
const twoManPlus = calculateQuote(crewStart, {
  serviceType: 'Man with Van',
  distanceMiles: 10,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 5, weightType: 'large', handlingMultiplier: 1 }],
  access: baseAccess,
  extras: {},
})
assert(twoManPlus.crewStartingPrice === 20, '2 men starting price is £20')
const tinyOne = calculateQuote(crewStart, {
  serviceType: 'Man with Van',
  distanceMiles: 0.5,
  crewSize: 1,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Box', quantity: 1, volumePerUnitM3: 0.1, weightType: 'small', handlingMultiplier: 1 }],
  access: baseAccess,
  extras: {},
})
assert(
  tinyOne.estimatedTotal === settings.minimumJobPriceOneMan,
  '1 man minimum still wins when £20 plus the rest is lower',
)

console.log('\n=== Volume band on inventory only (new upper bands) ===')
approx(D.volumeMultiplier, 1.14, 0.01, '5 m³ smooth between ×1.1 and ×1.2')
approx(E.volumeMultiplier, 1.2286, 0.01, '10 m³ smooth between ×1.2 and ×1.3')
assert(F.volumeMultiplier === 1.4, '20 m³ uses flat 20–30 band ×1.4')
const at19 = quote({
  distanceMiles: 50,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 19.99, weightType: 'large', handlingMultiplier: 1 }],
})
assert(at19.volumeMultiplier === 1.3, '19.99 m³ uses flat 15–20 band ×1.3')
const at25 = quote({
  distanceMiles: 5,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'Load', quantity: 1, volumePerUnitM3: 25, weightType: 'large', handlingMultiplier: 1 }],
})
assert(at25.volumeMultiplier === 1.4, '25 m³ uses 20–30 band ×1.4')
const dBaseVol = D.baseVolumePrice
const dVol = D.volumePrice
assert(Math.abs(dVol - dBaseVol * D.volumeMultiplier) < 0.02, 'volume £ = base volume £ × smooth mult only')
// Whole-quote must not be scaled by volume band: distance should equal miles × rate
assert(Math.abs(D.distancePrice - 10 * settings.pricePerMile) < 0.02, 'mileage not scaled by volume band')

console.log('\n=== House Removals remains higher floor / scalable ===')
const house = calculateQuote(settings, {
  serviceType: 'House Removals',
  distanceMiles: 20,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [{ name: 'House load', quantity: 1, volumePerUnitM3: 25, weightType: 'large', handlingMultiplier: 1 }],
  access: baseAccess,
  extras: {},
})
assert(house.estimatedTotal > F.estimatedTotal, 'House Removals large job prices above MWV F')
assert(house.serviceBasePrice >= 100, 'House Removals starting price stays elevated')
assert(
  Math.abs(
    house.subtotalBeforeSurcharges -
      (house.serviceBasePrice + house.distancePrice + house.volumePrice + house.accessTotal + house.extrasTotal),
  ) < 0.02,
  'House Removals starting price is included before mileage and volume',
)

console.log('\n=== Extra-charge path parity (volume + specialist heavy) ===')
const extraFridge = calculateExtraItemsCharge(settings, FRIDGE)
assert(extraFridge.totalVolumeM3 === 0.95, 'extra charge uses raw m³')
assert(
  Math.abs(
    extraFridge.estimatedAmount - extraFridge.totalVolumeM3 * settings.pricePerCubicMetre * extraFridge.volumeMultiplier,
  ) < 0.02,
  'fridge extra = raw volume £ × smooth volume mult (no specialist heavy)',
)
const extraAmerican = calculateExtraItemsCharge(settings, [
  { name: 'American fridge', quantity: 1, volumePerUnitM3: 1.6, weightType: 'heavy', heavyFee: true },
])
assert(extraAmerican.estimatedAmount > 1.6 * settings.pricePerCubicMetre, 'specialist heavy adds fee on extras path')

console.log('\n=== Reconcile display totals ===')
for (const [name, b] of [
  ['A', A],
  ['B', B],
  ['C', C],
  ['D', D],
  ['E', E],
  ['F', F],
]) {
  const r = verifyBreakdownReconcilesWithTotal(b)
  assert(r.ok, `${name} breakdown reconciles (delta ${r.delta})`)
}

console.log('\n=== Fuel default ===')
assert(settings.fuelSurchargeEnabled === false, 'fuel surcharge disabled in defaults')
assert(settings.stairsAccessPerM3PerFloor === 2, 'default stairs access £2/m³/floor')
assert(settings.liftAccessPerM3PerAddress === 1, 'default lift access £1/m³/address')

console.log('\n=== Volume stairs / lift access (2 m³ verification) ===')
const load2 = [{ name: 'Load', quantity: 1, volumePerUnitM3: 2, weightType: 'large', handlingMultiplier: 1 }]
function quoteAccessCase(access) {
  return calculateQuote(settings, {
    serviceType: 'Furniture Delivery',
    distanceMiles: 1,
    mapboxRouteDurationSeconds: 360,
    crewSize: 2,
    moveDate: '2026-09-18',
    lineItems: load2,
    access: {
      longWalk: false,
      parking: false,
      stairsFlights: 0,
      ...access,
    },
    extras: {},
  })
}
const bothNoLift = quoteAccessCase({
  pickupFloor: 3,
  deliveryFloor: 1,
  pickupLift: false,
  deliveryLift: false,
})
const bothLift = quoteAccessCase({
  pickupFloor: 3,
  deliveryFloor: 1,
  pickupLift: true,
  deliveryLift: true,
})
const mixStairsLift = quoteAccessCase({
  pickupFloor: 3,
  deliveryFloor: 1,
  pickupLift: false,
  deliveryLift: true,
})
const ground = quoteAccessCase({
  pickupFloor: 0,
  deliveryFloor: 0,
  pickupLift: null,
  deliveryLift: null,
})
approx(bothNoLift.accessTotal, 16, 0.02, '2 m³ · pickup 3 + delivery 1 · both stairs = £16')
approx(bothLift.accessTotal, 4, 0.02, '2 m³ · both lift = £4')
approx(mixStairsLift.accessTotal, 14, 0.02, '2 m³ · collection stairs + delivery lift = £14')
approx(ground.accessTotal, 0, 0.02, 'both ground = £0 access')
assert(
  mixStairsLift.accessLines.some((l) => /Collection access — stairs/i.test(l.label)),
  'labels collection stairs access',
)
assert(
  mixStairsLift.accessLines.some((l) => /Delivery access — lift/i.test(l.label)),
  'labels delivery lift access',
)
assert(bothNoLift.accessVolumeMultiplier === 1, 'access never uses volume-band multiplier')

const rateBump = calculateQuote(
  { ...settings, stairsAccessPerM3PerFloor: 3, liftAccessPerM3PerAddress: 2 },
  {
    serviceType: 'Furniture Delivery',
    distanceMiles: 1,
    mapboxRouteDurationSeconds: 360,
    crewSize: 2,
    moveDate: '2026-09-18',
    lineItems: load2,
    access: {
      pickupFloor: 3,
      deliveryFloor: 1,
      pickupLift: false,
      deliveryLift: true,
      longWalk: false,
      parking: false,
      stairsFlights: 0,
    },
    extras: {},
  },
)
approx(rateBump.accessTotal, 22, 0.02, 'admin rate change: 2×3×£3 + 2×£2 = £22')
assert(
  !rateBump.accessLines.some((l) => /Floor\/access|No lift supplement|% of no-lift/i.test(l.label)),
  'no legacy floor/no-lift lines in breakdown',
)

const {
  applyServicePackageToQuote,
  packageFeeForBase,
  quoteServicePackageTotals,
  resolveServicePackages,
  validateServicePackageSettings,
} = await loadSrc('lib/servicePackages.js')
const packages = resolveServicePackages(settings)
const premiumOn85 = applyServicePackageToQuote({ baseTotal: 85, packageId: 'premium', settings, declaredVolumeM3: 0.1 })
const platinumOn85 = applyServicePackageToQuote({ baseTotal: 85, packageId: 'platinum', settings, declaredVolumeM3: 0.1 })
const standardOn85 = applyServicePackageToQuote({ baseTotal: 85, packageId: 'standard', settings, declaredVolumeM3: 0.1 })
approx(standardOn85.finalTotal, 85, 0.001, '£85 standard stays £85')
approx(premiumOn85.fee, 25, 0.001, '£85 premium fee is the £25 minimum')
approx(premiumOn85.finalTotal, 110, 0.001, '£85 + premium = £110')
approx(platinumOn85.fee, 55, 0.001, '£85 platinum fee is the £55 minimum')
approx(platinumOn85.finalTotal, 140, 0.001, '£85 + platinum = £140')
const premiumOn300 = packageFeeForBase(300, packages.premium)
approx(premiumOn300, 36, 0.001, '12% of £300 beats the £25 minimum')
const once = quoteServicePackageTotals(85, settings)
assert(once.find((row) => row.id === 'premium').total === 110, 'preview total adds the fee once')
assert(
  validateServicePackageSettings({
    servicePackages: {
      premium: { ...packages.premium, maxForgottenItems: 8 },
      platinum: { ...packages.platinum, maxForgottenItems: 4 },
    },
  }).some((msg) => /forgotten-item/i.test(msg)),
  'platinum item limit cannot be below premium',
)
const blocked = applyServicePackageToQuote({
  baseTotal: 85,
  packageId: 'platinum',
  settings,
  declaredVolumeM3: 17.5,
  vehicleCapacityM3: 18,
})
assert(blocked.packageId === 'standard' && blocked.blocked, 'platinum is blocked when the reserve exceeds van capacity')

console.log('\n=== Upright piano special handling / stairs ===')
const PIANO = [
  {
    name: 'Upright piano',
    quantity: 1,
    volumePerUnitM3: 1.5,
    weightType: 'heavy',
    heavyFee: true,
    handlingFeeOverride: 120,
    specialStairFeePerFloor: 40,
  },
]
const pianoSettings = { ...settings, heavyItemHandlingCharge: 20 }

function pianoQuote(partial) {
  return calculateQuote(pianoSettings, {
    serviceType: 'Man with Van',
    distanceMiles: 0,
    crewSize: 2,
    moveDate: '2026-09-18',
    lineItems: PIANO,
    access: { ...baseAccess, ...partial },
    extras: {},
  })
}

const pianoGG = pianoQuote({ pickupFloor: 0, deliveryFloor: 0 })
approx(
  pianoGG.accessLines.find((l) => /Upright piano – specialist handling/i.test(l.label))?.amount ?? 0,
  120,
  0.02,
  'piano ground→ground specialist handling £120',
)
assert(
  !pianoGG.accessLines.some((l) => /Upright piano – stairs/i.test(l.label)),
  'piano ground→ground has no stairs line',
)
assert(
  !pianoGG.accessLines.some(
    (l) => /^Floor\/access/i.test(l.label) || /^No lift/i.test(l.label) || /^Stairs \(/i.test(l.label),
  ),
  'piano-only skips standard floor/no-lift/stairs',
)
assert(
  !pianoGG.accessLines.some((l) => /^Specialist heavy handling/i.test(l.label)),
  'piano override is not double-counted in aggregated heavy fee',
)

const piano1G = pianoQuote({ pickupFloor: 1, deliveryFloor: 0 })
approx(
  (piano1G.accessLines.find((l) => /specialist handling/i.test(l.label))?.amount ?? 0) +
    (piano1G.accessLines.find((l) => /Upright piano – stairs/i.test(l.label))?.amount ?? 0),
  160,
  0.02,
  'piano floor1→ground = £160 total special fees',
)

const piano11 = pianoQuote({ pickupFloor: 1, deliveryFloor: 1 })
approx(
  (piano11.accessLines.find((l) => /specialist handling/i.test(l.label))?.amount ?? 0) +
    (piano11.accessLines.find((l) => /Upright piano – stairs/i.test(l.label))?.amount ?? 0),
  200,
  0.02,
  'piano floor1→floor1 = £200 total special fees',
)

const piano21 = pianoQuote({ pickupFloor: 2, deliveryFloor: 1 })
approx(
  (piano21.accessLines.find((l) => /specialist handling/i.test(l.label))?.amount ?? 0) +
    (piano21.accessLines.find((l) => /Upright piano – stairs/i.test(l.label))?.amount ?? 0),
  240,
  0.02,
  'piano floor2→floor1 = £240 total special fees',
)

const pianoLiftOnly = pianoQuote({
  pickupFloor: 1,
  deliveryFloor: 0,
  pickupLift: true,
})
approx(
  (pianoLiftOnly.accessLines.find((l) => /specialist handling/i.test(l.label))?.amount ?? 0) +
    (pianoLiftOnly.accessLines.find((l) => /Upright piano – stairs/i.test(l.label))?.amount ?? 0),
  160,
  0.02,
  'lift Yes alone does not waive piano stair floors',
)

const pianoLiftSuitable = pianoQuote({
  pickupFloor: 1,
  deliveryFloor: 0,
  pickupLift: true,
  pickupLiftSuitableForSpecialItems: true,
})
approx(
  pianoLiftSuitable.accessLines.find((l) => /specialist handling/i.test(l.label))?.amount ?? 0,
  120,
  0.02,
  'suitable lift waives pickup floors — handling only £120',
)
assert(
  !pianoLiftSuitable.accessLines.some((l) => /Upright piano – stairs/i.test(l.label)),
  'suitable lift + no extra flights → no piano stairs line',
)

const mixed = calculateQuote(pianoSettings, {
  serviceType: 'Man with Van',
  distanceMiles: 0,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [
    ...PIANO,
    { name: '2-seater sofa', quantity: 1, volumePerUnitM3: 1.2, weightType: 'large' },
  ],
  access: {
    ...baseAccess,
    pickupFloor: 1,
    deliveryFloor: 0,
    pickupLift: false,
  },
  extras: {},
})
assert(
  mixed.accessLines.some((l) => /^Collection access — stairs/i.test(l.label)),
  'mixed order keeps volume stairs access for ordinary furniture',
)
assert(
  mixed.accessLines.some((l) => /Upright piano – specialist handling/i.test(l.label)),
  'mixed order still bills piano specialist handling separately',
)
assert(
  mixed.accessLines.some((l) => /Upright piano – stairs/i.test(l.label)),
  'mixed order bills piano stairs separately',
)

const overrideZero = calculateQuote(pianoSettings, {
  serviceType: 'Man with Van',
  distanceMiles: 0,
  crewSize: 2,
  moveDate: '2026-09-18',
  lineItems: [
    {
      name: 'Heavy with zero handling',
      quantity: 1,
      volumePerUnitM3: 0.5,
      weightType: 'heavy',
      handlingFeeOverride: 0,
    },
  ],
  access: baseAccess,
  extras: {},
})
assert(
  !overrideZero.accessLines.some((l) => /specialist|heavy/i.test(l.label)),
  'handlingFeeOverride 0 means no handling fee',
)

if (failed > 0) {
  console.error(`\n${failed} assertion(s) failed`)
  process.exit(1)
}
console.log('\nAll pricing regression tests passed.')

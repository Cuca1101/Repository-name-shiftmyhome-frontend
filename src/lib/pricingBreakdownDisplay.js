/**

 * Read-only breakdown display helpers — no pricing recalculation.

 * Used by quote UI, emails, and mobile debug card.

 */



const money = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0)

/**
 * @param {number | null | undefined} crewSize
 */
function crewStartingPriceRowLabel(crewSize) {
  const n = Math.round(Number(crewSize) || 0)
  if (n === 1) return 'Starting price (1 man)'
  if (n === 2) return 'Starting price (2 men)'
  return 'Starting price'
}



/**

 * @param {import('./pricingCalculator.js').BreakdownLine[]} lines

 * @param {(line: import('./pricingCalculator.js').BreakdownLine) => boolean} pred

 */

function sumLineAmounts(lines, pred) {

  return money((lines || []).reduce((s, l) => (pred(l) ? s + (Number(l.amount) || 0) : s), 0))

}



/**

 * Standard grouped rows for debug / admin preview (amounts from engine output only).

 * @param {import('./pricingCalculator.js').PriceBreakdown | null | undefined} b

 * @returns {{ label: string, amount: number, isDiscount?: boolean, isTotal?: boolean }[]}

 */

export function buildStandardPricingDisplayRows(b) {

  if (!b) return []



  const access = b.accessLines || []

  const extras = b.extrasLines || []

  const surcharges = b.surchargeLines || []

  const discounts = b.discountLines || []



  const isVolumeStairsAccess = (l) => /^(Collection|Delivery) access — stairs/i.test(l.label)
  const isVolumeLiftAccess = (l) => /^(Collection|Delivery) access — lift/i.test(l.label)
  const isLegacyFloorAccess = (l) => /^Floor\/access/i.test(l.label)
  const isLegacyLiftAccess = (l) =>
    /^No lift supplement/i.test(l.label) ||
    /^Lift access charge/i.test(l.label) ||
    /^Lift access \(/i.test(l.label)

  const stairsAccessCharges = sumLineAmounts(access, isVolumeStairsAccess)
  const liftAccessCharges = sumLineAmounts(access, isVolumeLiftAccess)
  const floorCharges = sumLineAmounts(access, isLegacyFloorAccess)
  const liftCharges = sumLineAmounts(access, isLegacyLiftAccess)

  const heavyCharges = sumLineAmounts(
    access,
    (l) =>
      /^Heavy item/i.test(l.label) ||
      /^Specialist heavy/i.test(l.label) ||
      /– specialist handling$/i.test(l.label) ||
      /- specialist handling$/i.test(l.label),
  )

  const specialStairCharges = sumLineAmounts(
    access,
    (l) =>
      !isVolumeStairsAccess(l) &&
      (/– stairs$/i.test(l.label) || /- stairs$/i.test(l.label)),
  )

  const accessCharges = sumLineAmounts(
    access,
    (l) =>
      !isVolumeStairsAccess(l) &&
      !isVolumeLiftAccess(l) &&
      !isLegacyFloorAccess(l) &&
      !isLegacyLiftAccess(l) &&
      !/^Heavy item/i.test(l.label) &&
      !/^Specialist heavy/i.test(l.label) &&
      !/– specialist handling$/i.test(l.label) &&
      !/- specialist handling$/i.test(l.label) &&
      !/– stairs$/i.test(l.label) &&
      !/- stairs$/i.test(l.label),
  )



  const crewLabour =

    b.crewLabourTotal != null && Number.isFinite(b.crewLabourTotal)

      ? money(b.crewLabourTotal)

      : sumLineAmounts(extras, (l) => /crew member \(labour\)/i.test(l.label))



  const fuelSurcharge =

    b.fuelSurchargeAmount != null && Number.isFinite(b.fuelSurchargeAmount)

      ? money(b.fuelSurchargeAmount)

      : sumLineAmounts(extras, (l) => /^Fuel surcharge/i.test(l.label))



  const waitingTime = sumLineAmounts(extras, (l) => /^Waiting time/i.test(l.label))

  const packing = sumLineAmounts(

    extras,

    (l) => /packing/i.test(l.label) && !/dismantling|reassembly/i.test(l.label),

  )

  const dismantling = sumLineAmounts(extras, (l) => /^Dismantling/i.test(l.label))

  const reassembly = sumLineAmounts(extras, (l) => /^Reassembly/i.test(l.label))

  const exactArrival = sumLineAmounts(extras, (l) => /^Exact arrival/i.test(l.label))

  const sameDay = sumLineAmounts(surcharges, (l) => /same-day/i.test(l.label))

  const weekend = sumLineAmounts(surcharges, (l) => /weekend|saturday|sunday/i.test(l.label))

  const bankHoliday = sumLineAmounts(surcharges, (l) => /bank holiday/i.test(l.label))



  const discountAmount = money(

    discounts.reduce((s, l) => s + Math.abs(Number(l.amount) || 0), 0) ||

      Number(b.discountTotal) ||

      0,

  )



  const calculatedBeforeMultiplier =
    b.calculatedSubtotalBeforeMultiplier != null
      ? money(b.calculatedSubtotalBeforeMultiplier)
      : money(
          (b.distancePrice || 0) +
            (b.volumePrice || 0) +
            (b.accessTotal || 0) +
            (b.extrasTotal || 0) +
            (b.surchargesTotal || 0),
        )

  const volumeMultiplier = b.volumeMultiplier != null ? Number(b.volumeMultiplier) : 1
  const volumeScalingAmount = money(b.volumeScalingAmount ?? 0)
  const scaledSubtotal = money(b.scaledSubtotal ?? calculatedBeforeMultiplier)
  const minimumBaseAdjustment = money(b.minimumBaseAdjustment ?? 0)
  const minimumJobAdjustment = money(b.minimumJobAdjustment ?? 0)

  /** @type {{ label: string, amount: number, isDiscount?: boolean, isTotal?: boolean }[]} */
  const rows = [
    ...(money(b.serviceBasePrice) > 0
      ? [{ label: 'Starting price', amount: money(b.serviceBasePrice) }]
      : []),
    ...(money(b.crewStartingPrice) > 0
      ? [{ label: crewStartingPriceRowLabel(b.crewSizeUsedInPricing), amount: money(b.crewStartingPrice) }]
      : []),
    { label: 'Mileage Price', amount: money(b.distancePrice) },
    {
      label: 'Volume Price (raw m³)',
      amount: money(b.baseVolumePrice != null ? b.baseVolumePrice : b.volumePrice),
    },
  ]

  if (volumeMultiplier !== 1 && volumeScalingAmount !== 0) {
    rows.push({
      label: `Volume band on inventory only (×${volumeMultiplier.toFixed(2)}${b.volumeMultiplierBand ? ` — ${b.volumeMultiplierBand}` : ''})`,
      amount: volumeScalingAmount,
    })
  }

  rows.push(
    { label: 'Crew Labour', amount: crewLabour },
    { label: 'Fuel Surcharge', amount: fuelSurcharge },
    { label: 'Access Charges', amount: accessCharges },
    {
      label: 'Stairs access (m³ × floors)',
      amount: money(stairsAccessCharges + floorCharges),
    },
    {
      label: 'Lift access (m³ per address)',
      amount: money(liftAccessCharges + liftCharges),
    },
    { label: 'Heavy Item Charges', amount: heavyCharges },
    ...(specialStairCharges > 0
      ? [{ label: 'Special Stair Charges', amount: specialStairCharges }]
      : []),
    { label: 'Waiting Time', amount: waitingTime },
    { label: 'Packing', amount: packing },
    { label: 'Dismantling', amount: dismantling },
    { label: 'Reassembly', amount: reassembly },
    { label: 'Exact Arrival Premium', amount: exactArrival },
    { label: 'Subtotal (before peak-date surcharge)', amount: calculatedBeforeMultiplier },
  )

  rows.push({ label: 'Scaled Subtotal', amount: scaledSubtotal })

  if (minimumBaseAdjustment > 0) {
    rows.push({ label: 'Minimum Base Threshold Adjustment (floor)', amount: minimumBaseAdjustment })
  }
  if (minimumJobAdjustment > 0) {
    rows.push({ label: 'Minimum Job Price Adjustment (floor)', amount: minimumJobAdjustment })
  }
  rows.push(
    { label: 'Same Day Surcharge', amount: sameDay },
    { label: 'Weekend Surcharge', amount: weekend },
    { label: 'Bank Holiday Surcharge', amount: bankHoliday },
    { label: 'Discounts', amount: discountAmount, isDiscount: true },
  )

  if (b.servicePackageFee > 0) {
    rows.push({
      label: b.servicePackageUpgradeLabel || 'Package upgrade',
      amount: money(b.servicePackageFee),
    })
  }

  const filtered = rows.filter((row) => row.amount !== 0)

  if (b.estimatedTotal != null && Number.isFinite(b.estimatedTotal)) {
    filtered.push({
      label: 'Final Estimated Total',
      amount: money(b.estimatedTotal),
      isTotal: true,
    })
  }

  return filtered
}



/**

 * Verify grouped display rows reconcile with engine total (excluding final total row).

 * @param {import('./pricingCalculator.js').PriceBreakdown | null | undefined} b

 */

export function verifyBreakdownReconcilesWithTotal(b) {

  if (!b || b.estimatedTotal == null) return { ok: true, delta: 0 }

  const scaled = money(b.scaledSubtotal ?? 0)

  const computed = money(
    scaled -
      (b.discountTotal || 0) +
      (b.minimumApplied || 0) +
      (b.surchargesTotal || 0) +
      (b.servicePackageFee || 0),
  )

  const delta = money(b.estimatedTotal - computed)

  return { ok: Math.abs(delta) < 0.02, delta, computed, estimatedTotal: b.estimatedTotal }

}



/**

 * Flatten price breakdown for UI lists (desktop sidebar, mobile summary, emails).

 * @param {import('./pricingCalculator.js').PriceBreakdown | null | undefined} b

 * @returns {{ label: string, amount: number, isDiscount?: boolean }[]}

 */

export function collectBreakdownDisplayLines(b) {

  if (!b) return []

  /** @type {{ label: string, amount: number, isDiscount?: boolean }[]} */

  const rows = [

    ...(b.serviceBasePrice > 0 ? [{ label: 'Starting price', amount: b.serviceBasePrice }] : []),

    ...(b.crewStartingPrice > 0
      ? [{ label: crewStartingPriceRowLabel(b.crewSizeUsedInPricing), amount: b.crewStartingPrice }]
      : []),

    { label: 'Distance', amount: b.distancePrice },

    { label: `Volume (${b.totalCubicMetres.toFixed(2)} m³)`, amount: b.volumePrice },

  ]

  for (const l of b.accessLines || []) rows.push({ label: l.label, amount: l.amount })

  for (const l of b.extrasLines || []) rows.push({ label: l.label, amount: l.amount })

  for (const l of b.surchargeLines || []) rows.push({ label: l.label, amount: l.amount })

  if (b.volumeScalingAmount != null && b.volumeScalingAmount !== 0) {
    rows.push({
      label: `Volume band on inventory (×${b.volumeMultiplier ?? 1})`,
      amount: b.volumeScalingAmount,
    })
  }

  for (const l of b.discountLines || []) {

    rows.push({ label: l.label, amount: l.amount, isDiscount: true })

  }

  if (b.minimumApplied > 0) {

    rows.push({ label: 'Minimum price adjustment', amount: b.minimumApplied })

  }

  if (b.servicePackageFee > 0) {
    rows.push({
      label: b.servicePackageUpgradeLabel || 'Package upgrade',
      amount: b.servicePackageFee,
    })
  }

  return rows

}



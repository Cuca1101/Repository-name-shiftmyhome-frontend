/**
 * Lift question — all floors except ground (basement counts like 1st floor).
 * @param {number | null | undefined} floor
 */
export function floorNeedsLiftQuestion(floor) {
  if (floor == null || !Number.isFinite(Number(floor))) return false
  return Number(floor) !== 0
}

export function floorHasLiftPricing(floor) {
  return floorNeedsLiftQuestion(floor)
}

/**
 * Per-floor access charges: basement = 1 level, ground = 0, 1st+ = as selected.
 * @param {number | null | undefined} floor
 */
export function effectiveFloorLevelsForPricing(floor) {
  if (floor == null || !Number.isFinite(Number(floor))) return 0
  const n = Number(floor)
  if (n === 0) return 0
  if (n === -1) return 1
  return Math.max(0, n)
}

/** Wizard / pricing: lift is only stored when the floor is not ground. */
export function liftValueForFloor(floor, lift) {
  if (!floorNeedsLiftQuestion(floor)) return null
  return lift == null ? null : Boolean(lift)
}

/** Email / admin display — omit lift on ground floor only. */
export function formatAccessLiftLabel(floor, lift) {
  if (!floorNeedsLiftQuestion(floor)) return null
  if (lift == null) return null
  return lift === true ? 'Yes' : 'No'
}

const money = (n) => Math.round(Number(n) * 100) / 100

/**
 * @deprecated Old with-lift % model — kept for historical imports only; new engine ignores it.
 * @param {Record<string, unknown>|null|undefined} settings
 */
export function resolveWithLiftAccessPercentOfNoLift(settings) {
  const raw = settings?.withLiftAccessPercentOfNoLift
  if (raw === undefined || raw === null || raw === '') return 50
  const n = Number(raw)
  if (!Number.isFinite(n)) return 50
  return Math.max(0, Math.min(100, n))
}

/**
 * @deprecated Volume×access toggle removed — new stairs/lift rates use raw m³ only.
 * @param {Record<string, unknown>|null|undefined} _settings
 * @param {number} volumeMultiplier
 * @param {number} [_totalCubicMetres]
 */
export function resolveAccessVolumeScale(_settings, volumeMultiplier, _totalCubicMetres) {
  const band =
    Number.isFinite(Number(volumeMultiplier)) && Number(volumeMultiplier) > 0
      ? Number(volumeMultiplier)
      : 1
  return {
    enabled: false,
    scale: 1,
    bandMult: band,
    m3Factor: 1,
    referenceM3: 0,
  }
}

/**
 * @deprecated Old floor+no-lift stack — unused by the new volume access formula.
 */
export function fullNoLiftStairsAccessAmount(
  floorLevels,
  perFloorRate,
  noLiftFlat,
  accessVolumeMultiplier = 1,
) {
  const floors = Math.max(0, Number(floorLevels) || 0)
  const perFloor = Math.max(0, Number(perFloorRate) || 0)
  const noLift = Math.max(0, Number(noLiftFlat) || 0)
  const vol = Number(accessVolumeMultiplier)
  const mult = Number.isFinite(vol) && vol > 0 ? vol : 1
  return floors * (perFloor + noLift) * mult
}

/**
 * Admin rates for volume-based stairs / lift access.
 * @param {Record<string, unknown>|null|undefined} settings
 */
export function resolveVolumeAccessRates(settings) {
  const stairsRaw = Number(settings?.stairsAccessPerM3PerFloor)
  const liftRaw = Number(settings?.liftAccessPerM3PerAddress)
  return {
    stairsPerM3PerFloor: Number.isFinite(stairsRaw) && stairsRaw >= 0 ? stairsRaw : 2,
    liftPerM3PerAddress: Number.isFinite(liftRaw) && liftRaw >= 0 ? liftRaw : 1,
  }
}

/**
 * Split inventory m³ for one address into stairs vs lift volumes.
 * Ground floor → both 0. No usable lift → all stairs. Usable lift → non-fitting m³ on stairs, rest on lift.
 *
 * @param {{
 *   floorLevels: number,
 *   totalM3: number,
 *   nonFittingLiftM3?: number,
 *   liftUsable: boolean,
 * }} params
 */
export function splitAccessVolumesForAddress({
  floorLevels,
  totalM3,
  nonFittingLiftM3 = 0,
  liftUsable,
}) {
  const floors = Math.max(0, Number(floorLevels) || 0)
  const total = Math.max(0, Number(totalM3) || 0)
  if (floors <= 0 || total <= 0) {
    return { stairsM3: 0, liftM3: 0, floors: 0 }
  }
  if (!liftUsable) {
    return { stairsM3: money(total), liftM3: 0, floors }
  }
  const stairsM3 = money(Math.min(total, Math.max(0, Number(nonFittingLiftM3) || 0)))
  const liftM3 = money(Math.max(0, total - stairsM3))
  return { stairsM3, liftM3, floors }
}

/**
 * Build priced access lines for one address (collection or delivery).
 * @param {{
 *   sideLabel: 'collection' | 'delivery',
 *   floorLevels: number,
 *   totalM3: number,
 *   nonFittingLiftM3?: number,
 *   liftUsable: boolean,
 *   stairsPerM3PerFloor: number,
 *   liftPerM3PerAddress: number,
 * }} params
 * @returns {{ label: string, amount: number }[]}
 */
export function buildVolumeAccessLinesForAddress(params) {
  const {
    sideLabel,
    stairsPerM3PerFloor,
    liftPerM3PerAddress,
  } = params
  const { stairsM3, liftM3, floors } = splitAccessVolumesForAddress(params)
  /** @type {{ label: string, amount: number }[]} */
  const lines = []
  const stairsRate = Math.max(0, Number(stairsPerM3PerFloor) || 0)
  const liftRate = Math.max(0, Number(liftPerM3PerAddress) || 0)
  const sideTitle = sideLabel === 'delivery' ? 'Delivery' : 'Collection'

  if (stairsM3 > 0 && floors > 0 && stairsRate > 0) {
    const amount = money(stairsM3 * floors * stairsRate)
    if (amount > 0) {
      lines.push({
        label: `${sideTitle} access — stairs: ${stairsM3.toFixed(2)} m³ × ${floors} floor${floors === 1 ? '' : 's'} × £${stairsRate.toFixed(2)} = £${amount.toFixed(2)}`,
        amount,
      })
    }
  }

  if (liftM3 > 0 && liftRate > 0) {
    const amount = money(liftM3 * liftRate)
    if (amount > 0) {
      lines.push({
        label: `${sideTitle} access — lift: ${liftM3.toFixed(2)} m³ × £${liftRate.toFixed(2)} = £${amount.toFixed(2)}`,
        amount,
      })
    }
  }

  return lines
}

/**
 * @param {Record<string, unknown>} wizard
 * @returns {Record<string, null> | null}
 */
export function liftClearPatchForWizard(wizard) {
  /** @type {Record<string, null>} */
  const patch = {}
  if (!floorNeedsLiftQuestion(wizard?.pickupFloor) && wizard?.pickupLift != null) {
    patch.pickupLift = null
  }
  if (!floorNeedsLiftQuestion(wizard?.deliveryFloor) && wizard?.deliveryLift != null) {
    patch.deliveryLift = null
  }
  if (
    (!floorNeedsLiftQuestion(wizard?.pickupFloor) || wizard?.pickupLift !== true) &&
    wizard?.pickupLiftSuitableForSpecialItems != null
  ) {
    patch.pickupLiftSuitableForSpecialItems = null
  }
  if (
    (!floorNeedsLiftQuestion(wizard?.deliveryFloor) || wizard?.deliveryLift !== true) &&
    wizard?.deliveryLiftSuitableForSpecialItems != null
  ) {
    patch.deliveryLiftSuitableForSpecialItems = null
  }
  return Object.keys(patch).length > 0 ? patch : null
}

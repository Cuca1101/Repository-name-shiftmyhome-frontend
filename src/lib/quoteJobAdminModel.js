import { formatDateUK } from './formatDateDisplay'

/** @param {unknown} n */
function num(n) {
  const x = Number(n)
  return Number.isFinite(x) ? x : 0
}

/** @param {unknown} n */
function round2(n) {
  return Math.round(num(n) * 100) / 100
}

/**
 * UK postcode-ish tail, else first line shortened.
 * @param {unknown} address
 * @param {number} [maxLen]
 */
export function shortAddressLine(address, maxLen = 36) {
  const s = String(address ?? '')
    .trim()
    .replace(/\s+/g, ' ')
  if (!s) return '—'
  const pc = s.match(/([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\s*$/i)
  if (pc) {
    const before = s.slice(0, s.length - pc[0].length).trim()
    if (!before) return pc[1].toUpperCase()
    const head = before.length > maxLen ? `${before.slice(0, maxLen - 3)}…` : before
    return `${head} · ${pc[1].toUpperCase()}`
  }
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s
}

/**
 * Parse `formatQuoteBreakdownLines` output into labelled amounts.
 * @param {unknown} pricing
 */
export function parsePricingText(pricing) {
  const raw = String(pricing ?? '').trim()
  /** @type {{ label: string, amount: number }[]} */
  const lines = []
  let estimatedTotal = null
  /** @type {number|null} */
  let volumeM3 = null

  if (!raw) return { lines, estimatedTotal, volumeM3 }

  for (const line of raw.split('\n')) {
    const t = line.trim()
    if (!t) continue
    // Last ": £…" / ": −£…" wins — labels may embed earlier £ figures before the real amount.
    // Trailing notes after the amount are allowed (e.g. Volume: £8.75 (total 0.45 m³)).
    const m = t.match(/^(.*):\s*([−–-]?)£([\d,]+(?:\.\d{1,2})?)(.*)$/)
    if (!m) continue
    const label = m[1].trim()
    if (!label) continue
    const negative = Boolean(m[2])
    const amountRaw = parseFloat(m[3].replace(/,/g, ''))
    if (!Number.isFinite(amountRaw)) continue
    const amount = negative ? -Math.abs(amountRaw) : amountRaw
    lines.push({ label, amount })
    if (/estimated total/i.test(label)) estimatedTotal = Math.abs(amount)
    if (/^volume/i.test(label)) {
      const vol = t.match(/total\s*([\d.]+)\s*m³/i) || t.match(/([\d.]+)\s*m³/i)
      if (vol) volumeM3 = parseFloat(vol[1])
    }
  }

  return { lines, estimatedTotal, volumeM3 }
}

/**
 * Skip meta / duplicate lines when building the admin Linie | Sumă audit table.
 * @param {string} label
 */
function isPricingSumTableMetaLabel(label) {
  const L = String(label || '')
  return (
    /estimated total/i.test(L) ||
    /^move price$/i.test(L) ||
    /^service package$/i.test(L) ||
    /volume band on inventory/i.test(L)
  )
}

/**
 * "Service package: Standard" has no £ amount — parse from raw pricing text.
 * @param {unknown} pricing
 * @returns {string|null}
 */
export function parseServicePackageLabelFromPricing(pricing) {
  for (const line of String(pricing ?? '').split('\n')) {
    const m = line.trim().match(/^Service package:\s*(.+)$/i)
    if (m) {
      const name = m[1].trim()
      if (name) return name
    }
  }
  return null
}

/**
 * @param {unknown} snapshot
 * @param {unknown} [pricing]
 * @returns {string|null}
 */
export function resolveServicePackageDisplayName(snapshot, pricing) {
  if (snapshot && typeof snapshot === 'object') {
    const snap = /** @type {Record<string, unknown>} */ (snapshot)
    const display = String(snap.display_name || '').trim()
    if (display) return display
    const id = String(snap.service_package || snap.id || '').trim().toLowerCase()
    if (id === 'standard' || id === 'premium' || id === 'platinum') {
      return id.charAt(0).toUpperCase() + id.slice(1)
    }
  }
  return parseServicePackageLabelFromPricing(pricing)
}

/**
 * @param {string} label
 * @param {number} amount
 */
function isPricingDiscountRow(label, amount) {
  if (amount < 0) return true
  return /discount|best price|promo code/i.test(String(label || ''))
}

/**
 * Normalise inventory from quote JSON / display rows / wizard lines for heavy-fee lookup.
 * @param {{
 *   quoteInventory?: unknown,
 *   displayRows?: { name?: string, qty?: number, sizeType?: string }[],
 *   wizardLines?: Array<Record<string, unknown>>,
 * }} sources
 * @returns {Array<Record<string, unknown>>}
 */
export function collectInventoryRowsForHeavyFee(sources = {}) {
  /** @type {Array<Record<string, unknown>>} */
  const out = []
  const inv = sources.quoteInventory
  if (Array.isArray(inv) && inv.length) {
    for (const row of inv) {
      if (!row || typeof row !== 'object') continue
      out.push({
        name: row.item_name ?? row.name ?? 'Item',
        quantity: row.quantity,
        weightType: row.weight_type ?? row.weightType ?? row.size_category ?? row.size_type,
        heavyFee: row.heavyFee ?? row.heavy_fee,
        appliesHeavyHandlingFee: row.appliesHeavyHandlingFee ?? row.applies_heavy_handling_fee,
        handlingFeeOverride: row.handling_fee_override ?? row.handlingFeeOverride,
        specialStairFeePerFloor: row.special_stair_fee_per_floor ?? row.specialStairFeePerFloor,
      })
    }
    return out
  }
  if (Array.isArray(sources.wizardLines) && sources.wizardLines.length) {
    for (const row of sources.wizardLines) {
      if (!row || typeof row !== 'object') continue
      out.push({
        name: row.name ?? 'Item',
        quantity: row.quantity,
        weightType: row.weightType,
        heavyFee: row.heavyFee,
        appliesHeavyHandlingFee: row.appliesHeavyHandlingFee ?? row.heavyFee,
        handlingFeeOverride: row.handlingFeeOverride,
        specialStairFeePerFloor: row.specialStairFeePerFloor,
      })
    }
    return out
  }
  if (Array.isArray(sources.displayRows) && sources.displayRows.length) {
    for (const row of sources.displayRows) {
      out.push({
        name: row.name ?? 'Item',
        quantity: row.qty,
        weightType: row.sizeType,
      })
    }
  }
  return out
}

/**
 * Admin audit rows: charge lines → Subtotal → discounts → Service package → Estimated total.
 * Matches the saved quote `pricing` text (and live `formatQuoteBreakdownLines` output).
 * @param {unknown} pricing
 * @param {{
 *   packageLabel?: string | null,
 *   packageSnapshot?: unknown,
 *   specialistHeavyItems?: { name: string, quantity: number }[] | null,
 * }} [opts]
 * @returns {{
 *   label: string,
 *   amount: number | null,
 *   valueText?: string,
 *   isDiscount?: boolean,
 *   isSubtotal?: boolean,
 *   isTotal?: boolean,
 *   isPackage?: boolean,
 *   detailItems?: { name: string, quantity: number }[],
 * }[]}
 */
export function buildQuotePricingSumTableRows(pricing, opts = {}) {
  const { lines, estimatedTotal } = parsePricingText(pricing)
  const specialistHeavyItems = Array.isArray(opts.specialistHeavyItems)
    ? opts.specialistHeavyItems.filter((i) => i && String(i.name || '').trim())
    : []
  /** @type {{ label: string, amount: number, isDiscount?: boolean, detailItems?: { name: string, quantity: number }[] }[]} */
  const charges = []
  /** @type {{ label: string, amount: number, isDiscount?: boolean }[]} */
  const discounts = []

  for (const row of lines) {
    if (isPricingSumTableMetaLabel(row.label)) continue
    if (isPricingDiscountRow(row.label, row.amount)) {
      discounts.push({
        label: row.label,
        amount: -Math.abs(row.amount),
        isDiscount: true,
      })
      continue
    }
    if (row.amount === 0) continue
    /** @type {{ label: string, amount: number, detailItems?: { name: string, quantity: number }[] }} */
    const charge = { label: row.label, amount: row.amount }
    if (/specialist heavy handling/i.test(row.label) && specialistHeavyItems.length > 0) {
      charge.detailItems = specialistHeavyItems
    }
    charges.push(charge)
  }

  const subtotal = Math.round(charges.reduce((s, r) => s + r.amount, 0) * 100) / 100
  /** @type {{
   *   label: string,
   *   amount: number | null,
   *   valueText?: string,
   *   isDiscount?: boolean,
   *   isSubtotal?: boolean,
   *   isTotal?: boolean,
   *   isPackage?: boolean,
   *   detailItems?: { name: string, quantity: number }[],
   * }[]} */
  const rows = [...charges]
  if (charges.length > 0) {
    rows.push({ label: 'Subtotal', amount: subtotal, isSubtotal: true })
  }
  rows.push(...discounts)

  const packageLabel =
    (opts.packageLabel != null && String(opts.packageLabel).trim()) ||
    resolveServicePackageDisplayName(opts.packageSnapshot, pricing)
  if (packageLabel) {
    rows.push({
      label: 'Service package',
      amount: null,
      valueText: packageLabel,
      isPackage: true,
    })
  }

  if (estimatedTotal != null && Number.isFinite(estimatedTotal)) {
    rows.push({ label: 'Estimated total', amount: estimatedTotal, isTotal: true })
  }
  return rows
}

/**
 * @param {{ label: string, amount: number }[]} lines
 */
function categorizePricingLines(lines) {
  /** @type {{ label: string, amount: number }[]} */
  const base = []
  /** @type {{ label: string, amount: number }[]} */
  const distance = []
  /** @type {{ label: string, amount: number }[]} */
  const volume = []
  /** @type {{ label: string, amount: number }[]} */
  const floorAccess = []
  /** @type {{ label: string, amount: number }[]} */
  const noLift = []
  /** @type {{ label: string, amount: number }[]} */
  const heavy = []
  /** @type {{ label: string, amount: number }[]} */
  const extras = []
  /** @type {{ label: string, amount: number }[]} */
  const other = []

  for (const row of lines) {
    const L = row.label.toLowerCase()
    if (L.startsWith('base')) base.push(row)
    else if (L.startsWith('distance')) distance.push(row)
    else if (L.startsWith('volume')) volume.push(row)
    else if (L.includes('no lift') || /access — lift/i.test(L)) noLift.push(row)
    else if (L.includes('heavy item')) heavy.push(row)
    else if (/floor\/access|long walk|parking|access — stairs|stairs \(/i.test(row.label))
      floorAccess.push(row)
    else if (
      /packing|dismantl|reassembl|fragile|materials|waiting|helper|same-day|weekend|bank holiday|surcharge|minimum|discount|best price|promo/i.test(
        L,
      )
    )
      extras.push(row)
    else if (/estimated total/i.test(L)) {
      /* skip — shown separately */
    } else other.push(row)
  }

  return { base, distance, volume, floorAccess, noLift, heavy, extras, other }
}

/**
 * @param {Record<string, unknown>} quoteRow
 */
export function buildPricingBreakdownSections(quoteRow) {
  const { lines } = parsePricingText(quoteRow.pricing)
  return categorizePricingLines(lines)
}

/**
 * Extract "Label: value" pairs from enquiry text (wizard or quote form).
 * @param {unknown} details
 */
export function parseDetailsKeyValues(details) {
  const text = String(details ?? '')
  /** @type {Record<string, string>} */
  const map = {}
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([^:]+):\s*(.+)\s*$/)
    if (!m) continue
    const k = m[1].trim()
    const v = m[2].trim()
    if (!k || k.startsWith('===')) continue
    if (!(k in map) || !map[k]) map[k] = v
  }
  return map
}

/**
 * @param {unknown} v
 * @returns {string}
 */
function formatInventoryVolumeCell(v) {
  if (v == null || v === '') return '—'
  const s = String(v).trim()
  if (s === '—') return '—'
  if (/m³|m\^3/i.test(s)) return s
  const n = Number(String(s).replace(/,/g, ''))
  if (Number.isFinite(n)) return `${n} m³`
  return s
}

/** @param {unknown} v */
function positiveM3(v) {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/[^\d.]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

/** @param {number} n */
function roundM3(n) {
  return Math.round(n * 1000) / 1000
}

/**
 * Pipe table row: "Item name | 4 | 4 m³ | large"
 * @param {string} line
 * @returns {{ name: string, qty: number, volume: string, sizeType: string } | null}
 */
function parsePipeInventoryRow(line) {
  const t = line.trim()
  if (!t || t.startsWith('//') || t.startsWith('#')) return null
  if (!t.includes('|')) return null
  const cells = t.split('|').map((c) => c.trim())
  if (cells.length < 2 || !cells[0]) return null
  if (/^item$/i.test(cells[0]) && /^qty$/i.test(String(cells[1] || ''))) return null
  if (cells.length >= 4) {
    const qty = parseInt(cells[1], 10)
    return {
      name: cells[0],
      qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
      volume: cells[2] || '—',
      sizeType: cells[3] || '—',
    }
  }
  if (cells.length === 3) {
    const qty = parseInt(cells[1], 10)
    return {
      name: cells[0],
      qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
      volume: cells[2] || '—',
      sizeType: '—',
    }
  }
  if (cells.length === 2) {
    return { name: cells[0], qty: 1, volume: cells[1] || '—', sizeType: '—' }
  }
  return null
}

/**
 * Lines like: "  • Sofa ×2  (~3.2 m³ line vol, std)"
 * @param {unknown} inventoryText
 * @param {unknown} details
 */
export function parseInventoryTableRows(inventoryText, details) {
  /** @type {{ name: string, qty: number, volume: string, sizeType: string }[]} */
  const rows = []
  const invBlock = String(inventoryText ?? '').trim()
  const pushFromLine = (line) => {
    const pipe = parsePipeInventoryRow(line)
    if (pipe) {
      rows.push({
        ...pipe,
        volume: formatInventoryVolumeCell(pipe.volume),
      })
      return
    }
    const t = line.trim()
    const m = t.match(
      /^•\s*(.+?)\s*×\s*(\d+)\s*\(\s*~\s*([\d.]+)\s*m³\s*line\s*vol\s*,\s*([^)]+)\)/i,
    )
    if (m) {
      rows.push({
        name: m[1].trim().replace(/\s*\[[^\]]+\]/g, '').trim(),
        qty: parseInt(m[2], 10) || 0,
        volume: `${m[3]} m³`,
        sizeType: (m[4] || '').split(',')[0].trim() || '—',
      })
    }
  }

  for (const line of invBlock.split('\n')) pushFromLine(line)

  if (rows.length === 0 && details) {
    const d = String(details)
    const invIdx = d.indexOf('— Inventory —')
    const priceIdx = d.indexOf('— Estimated price —')
    const slice =
      invIdx >= 0 ? d.slice(invIdx, priceIdx >= 0 ? priceIdx : undefined) : ''
    for (const line of slice.split('\n')) pushFromLine(line)
  }

  return rows
}

/**
 * @param {Record<string, unknown>} q
 */
function quoteRowInventoryToRows(q) {
  const inv = q?.inventory
  if (!Array.isArray(inv)) return []
  /** @type {{ name: string, qty: number, volume: string, sizeType: string }[]} */
  const out = []
  /** @type {string[]} */
  const summaryChunks = []
  for (const row of inv) {
    if (row && typeof row === 'object' && 'summary' in row) {
      const keys = Object.keys(row).filter((k) => row[k] != null && row[k] !== '')
      // Wizard often stores one blob: [{ summary: "• Item ×1 (~… heavy)" }]
      if (keys.length <= 2 && !('item_name' in row) && !('name' in row && 'quantity' in row)) {
        summaryChunks.push(String(row.summary ?? ''))
        continue
      }
      out.push({ name: String(row.summary), qty: 1, volume: '—', sizeType: '—' })
    } else if (row && typeof row === 'object') {
      const qty = Math.max(1, num(row.quantity))
      // Wizard rows store m3 per unit; line_volume_m3 / volume_m3 already include quantity.
      const unit = positiveM3(row.unit_volume_m3 ?? row.m3)
      const line = positiveM3(row.line_volume_m3 ?? row.volume_m3)
      const lineM3 = line ?? (unit != null ? roundM3(unit * qty) : null)
      const unitM3 = unit ?? (line != null ? roundM3(line / qty) : null)
      out.push({
        name: String(row.item_name ?? row.name ?? 'Item'),
        qty,
        volume: formatInventoryVolumeCell(lineM3),
        unitVolume: formatInventoryVolumeCell(unitM3),
        sizeType: String(row.weight_type ?? row.size_category ?? row.size_type ?? '—'),
      })
    }
  }
  if (out.length) return out
  if (summaryChunks.length) {
    return parseInventoryTableRows(summaryChunks.join('\n'), null)
  }
  return []
}

/**
 * @param {Record<string, unknown>} q
 */
export function parseInventoryFromQuoteRow(q) {
  const fromJson = quoteRowInventoryToRows(q)
  if (fromJson.length) return fromJson
  return parseInventoryTableRows(q.inventory_text, q.details)
}

/**
 * Display-only: split free-text inventory when structured parsing returns nothing.
 * Does not modify stored data. Splits on newlines, then bullets (• · ●), then single-line commas.
 * @param {unknown} raw
 * @returns {{ name: string, qty: number, volume: string, sizeType: string }[]}
 */
export function parseInventoryFallbackDisplayLines(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return []
  let chunks = s.split(/\r?\n/).map((t) => t.trim()).filter(Boolean)
  if (chunks.length === 1) {
    chunks = s.split(/\s*[•·●]\s+/).map((t) => t.trim()).filter(Boolean)
  }
  if (chunks.length === 1 && s.includes(',')) {
    chunks = s
      .split(/,(?=\s*[^\s,])/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
  }
  if (chunks.length === 0) chunks = [s]
  return chunks.map((name) => ({
    name,
    qty: 1,
    volume: '—',
    sizeType: '—',
  }))
}

/**
 * Admin price for this booking. A migrated remaining-balance copy is not the price.
 * @param {Record<string, unknown>} q
 * @returns {number | null}
 */
function resolveAdminAgreedTotalGbp(q) {
  const reason = String(q.price_override_reason || '')
  if (/^Migrated from remaining_balance/i.test(reason)) return null
  const raw = q.agreed_price
  if (raw == null || String(raw).trim() === '') return null
  const agreed = Number(raw)
  if (!Number.isFinite(agreed) || agreed <= 0) return null
  return round2(agreed)
}

/**
 * Customer price for this booking. An admin price change replaces the original quote.
 * @param {Record<string, unknown>} q
 */
export function resolveCustomerTotalGbp(q) {
  const agreed = resolveAdminAgreedTotalGbp(q)
  if (agreed != null) return agreed
  const fromCol = num(q.estimated_total)
  if (fromCol > 0) return round2(fromCol)
  const { estimatedTotal } = parsePricingText(q.pricing)
  if (estimatedTotal != null && estimatedTotal > 0) return round2(estimatedTotal)
  return null
}

/**
 * @param {Record<string, unknown>} q
 * @param {number} adjustmentsSumGbp
 */
export function resolveFinancials(q, adjustmentsSumGbp = 0) {
  const baseTotal = resolveCustomerTotalGbp(q)
  const paid = round2(q.amount_paid)
  const adj = round2(adjustmentsSumGbp)
  const customerTotal = baseTotal != null ? round2(baseTotal + adj) : null
  const fromColBal = q.remaining_balance
  let remaining =
    fromColBal != null && String(fromColBal).trim() !== '' && Number.isFinite(Number(fromColBal))
      ? round2(fromColBal)
      : null
  if (remaining == null && customerTotal != null) {
    remaining = Math.max(0, round2(customerTotal - paid))
  }
  return { customerTotal, paid, remaining, baseQuoteTotal: baseTotal }
}

/**
 * @param {Record<string, unknown>} q
 */
export function deriveCardStatusBadge(q) {
  const st = String(q.status ?? '').trim()
  if (st === 'Cancelled') return { label: 'Cancelled', tone: 'slate' }
  if (String(q.payment_status) === 'paid') return { label: 'Paid', tone: 'emerald' }
  if (String(q.payment_status) === 'pending_payment') return { label: 'Pending payment', tone: 'amber' }
  if (st === 'Booked' || st === 'Completed') return { label: 'Booked', tone: 'sky' }
  return { label: 'Available', tone: 'amber' }
}

/**
 * @param {Record<string, unknown>} q
 * @param {Record<string, string>} [kv]
 */
export function formatMoveArrivalSummary(q, kv = {}) {
  const awRaw = String(q.arrival_window ?? '').trim()
  const arrivalTime = String(q.arrival_time ?? '').trim()
  const preferred = String(kv['Preferred arrival'] ?? '').trim()

  const rangeFrom = (text) => {
    const m = String(text).match(/(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/)
    if (!m) return null
    const pad = (h, min) => `${String(parseInt(h, 10)).padStart(2, '0')}:${String(parseInt(min, 10)).padStart(2, '0')}`
    return { start: pad(m[1], m[2]), end: pad(m[3], m[4]) }
  }

  const PRESETS = {
    flex_window: 'Flexible collection window',
    morning: 'Morning · 08:00–12:00',
    midday: 'Midday · 12:00–16:00',
    evening: 'Evening · 16:00–20:00',
    exact: 'Exact arrival time',
  }

  if (awRaw && awRaw !== '—') {
    if (PRESETS[awRaw]) return PRESETS[awRaw]
    if (rangeFrom(awRaw) || /exact|\(Exact/i.test(awRaw) || awRaw.includes('·')) return awRaw
    if (awRaw === 'flex_window' && arrivalTime) {
      const r = rangeFrom(arrivalTime)
      if (r) return `Flexible window · ${r.start}–${r.end}`
    }
    return awRaw
  }
  if (q.arrival_type === 'exact' && arrivalTime) return `${arrivalTime} (Exact time)`
  if (arrivalTime) {
    const r = rangeFrom(arrivalTime)
    if (r) return `Flexible window · ${r.start}–${r.end}`
  }
  if (preferred) return preferred
  return '—'
}

/**
 * Section-aware parser for wizard / quote-form enquiry text (handles duplicate labels across sections).
 * @param {unknown} details
 * @returns {Record<string, Record<string, string>>}
 */
export function parseWizardStructured(details) {
  const text = String(details ?? '')
  let section = '_'
  /** @type {Record<string, Record<string, string>>} */
  const sections = {}
  for (const line of text.split('\n')) {
    const secM = line.match(/^[—–-]\s*(.+?)\s*[—–-]\s*$/)
    if (secM) {
      section = secM[1].trim()
      if (!sections[section]) sections[section] = {}
      continue
    }
    const kv = line.match(/^\s*([^:]+):\s*(.+)$/)
    if (kv && section) {
      const k = kv[1].trim()
      const v = kv[2].trim()
      if (!k || k.startsWith('===')) continue
      if (!sections[section]) sections[section] = {}
      sections[section][k] = v
    }
  }
  return sections
}

/**
 * @param {Record<string, Record<string, string>>} sections
 * @param {string[]} names
 */
export function mergeDetailSections(sections, names) {
  /** @type {Record<string, string>} */
  const out = {}
  for (const n of names) {
    const block = sections[n]
    if (!block) continue
    for (const [k, v] of Object.entries(block)) {
      if (v && out[k] == null) out[k] = v
    }
  }
  return out
}

/**
 * @param {Record<string, unknown>} q
 */
function sumInventoryLineVolumeM3(q) {
  const rows = parseInventoryFromQuoteRow(q)
  if (!rows.length) return null
  let sum = 0
  let found = false
  for (const row of rows) {
    const match = String(row.volume || '').match(/([\d.]+)\s*m³/i)
    if (!match) continue
    const line = parseFloat(match[1])
    if (!Number.isFinite(line)) continue
    sum += line
    found = true
  }
  return found ? Math.round(sum * 100) / 100 : null
}

export function formatVolumeAndCrew(q) {
  const fromLines = sumInventoryLineVolumeM3(q)
  const { volumeM3 } = parsePricingText(q.pricing)
  const vol =
    fromLines != null
      ? `${fromLines.toFixed(2)} m³`
      : volumeM3 != null
        ? `${volumeM3.toFixed(2)} m³`
        : q.total_cubic_metres != null && num(q.total_cubic_metres) > 0
          ? `${num(q.total_cubic_metres).toFixed(2)} m³`
          : null
  const crewN = num(q.crew_size)
  const crew = crewN > 0 ? `${crewN} ${crewN === 1 ? 'person' : 'people'}` : null
  if (vol && crew) return `${vol} · ${crew}`
  if (vol) return vol
  if (crew) return crew
  return '—'
}

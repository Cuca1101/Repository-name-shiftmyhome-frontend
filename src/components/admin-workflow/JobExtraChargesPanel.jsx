import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  createExtraChargeRequest,
  fetchExtraChargeRequestsByQuoteId,
} from '../../lib/data/extraChargeRequestsRepository'
import { approveAndGenerateExtraChargePaymentLink } from '../../lib/extraChargePaymentLinkApi'
import PaymentLinkSharePanel from '../extra-charges/PaymentLinkSharePanel'
import { subscribeAdminDataRefresh } from '../../lib/adminDataRefresh'

const STATUS_LABELS = {
  pending_review: 'Submitted',
  pending_customer_payment: 'Awaiting customer payment',
  paid: 'Paid',
  declined: 'Customer refused',
  cancelled: 'Cancelled',
}

const FEE_REASONS = [
  { code: 'reschedule', label: 'Reschedule fee' },
  { code: 'waiting_time', label: 'Waiting time' },
  { code: 'access_difficulty', label: 'Access / parking difficulty' },
  { code: 'extra_labour', label: 'Extra labour' },
  { code: 'storage', label: 'Storage fee' },
  { code: 'cancellation', label: 'Cancellation fee' },
  { code: 'other', label: 'Other charge' },
]

function money(n) {
  if (n == null || n === '') return '—'
  return `£${Number(n).toFixed(2)}`
}

function formatItemLines(items) {
  if (!Array.isArray(items) || items.length === 0) return []
  return items.map((i) => {
    const name = i?.name || 'Item'
    const qty = Number(i?.quantity) || 1
    const vol = i?.volume_m3 ?? i?.volume_per_unit_m3
    const lineAmt =
      i?.line_amount_gbp != null && Number.isFinite(Number(i.line_amount_gbp))
        ? ` · £${Number(i.line_amount_gbp).toFixed(2)}`
        : ''
    const volPart = vol != null ? ` (${vol} m³)` : ''
    return `${name} ×${qty}${volPart}${lineAmt}`
  })
}

function paymentRef(req) {
  const id = req.stripePaymentIntentId ? String(req.stripePaymentIntentId) : ''
  if (!id) return null
  return id.length > 12 ? `…${id.slice(-12)}` : id
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())
}

/**
 * Extra charges for a booking: driver submissions + admin Add charge (payment link).
 * @param {{
 *   quoteId: string,
 *   quoteRef?: string,
 *   jobId?: string|null,
 *   customerEmail?: string,
 *   customerName?: string,
 * }} props
 */
export default function JobExtraChargesPanel({
  quoteId,
  quoteRef = '',
  jobId = null,
  customerEmail = '',
  customerName = '',
}) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [reasonCode, setReasonCode] = useState('reschedule')
  const [customLabel, setCustomLabel] = useState('')
  const [amount, setAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [email, setEmail] = useState(String(customerEmail || '').trim())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lastPaymentLink, setLastPaymentLink] = useState('')
  const [lastApprovedAmount, setLastApprovedAmount] = useState(null)

  const load = useCallback(async () => {
    if (!quoteId) {
      setRows([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const data = await fetchExtraChargeRequestsByQuoteId(quoteId)
      setRows(data)
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [quoteId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setEmail(String(customerEmail || '').trim())
  }, [customerEmail])

  useEffect(() => {
    return subscribeAdminDataRefresh(() => {
      void load()
    })
  }, [load])

  useEffect(() => {
    if (!quoteId) return undefined
    const timer = setInterval(() => {
      void load()
    }, 60_000)
    return () => clearInterval(timer)
  }, [quoteId, load])

  async function handleCreateCharge(e) {
    e.preventDefault()
    setError('')
    const reason = FEE_REASONS.find((r) => r.code === reasonCode) || FEE_REASONS[0]
    const feeLabel =
      reason.code === 'other'
        ? String(customLabel || '').trim() || 'Other charge'
        : reason.label
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a charge amount greater than zero.')
      return
    }
    if (!isValidEmail(email)) {
      setError('Enter a valid customer email for the payment link.')
      return
    }

    setBusy(true)
    try {
      const created = await createExtraChargeRequest({
        quoteId,
        jobId: jobId || null,
        usePricingEngine: false,
        feeLabel,
        reasonCode: reason.code,
        estimatedAmount: amt,
        notes: String(notes || '').trim() || null,
        customerEmail: email.trim(),
        customerName: String(customerName || '').trim() || null,
        bookingReference: String(quoteRef || '').trim() || null,
      })

      const { paymentLink, approvedAmount } = await approveAndGenerateExtraChargePaymentLink({
        requestId: created.id,
        approvedAmount: amt,
        customerEmail: email.trim(),
        customerName: String(customerName || '').trim(),
        bookingReference: String(quoteRef || '').trim(),
      })

      setLastPaymentLink(paymentLink)
      setLastApprovedAmount(approvedAmount)
      setShowForm(false)
      setAmount('')
      setNotes('')
      setCustomLabel('')
      await load()
    } catch (err) {
      setError(err?.message || 'Could not create charge.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-500">Loading extra charges…</p>
  }

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">
          {rows.length === 0
            ? 'No extra charges yet — add a reschedule fee or other charge below.'
            : `${rows.length} charge${rows.length === 1 ? '' : 's'} — updates when customer pays`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowForm((v) => !v)
              setError('')
            }}
            className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
          >
            {showForm ? 'Close' : 'Add charge'}
          </button>
          <Link
            to="/admin/extra-charges"
            className="text-xs font-semibold text-brand-700 hover:underline"
          >
            All extra charges →
          </Link>
        </div>
      </div>

      {showForm ? (
        <form
          onSubmit={(e) => void handleCreateCharge(e)}
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3"
        >
          <p className="text-xs font-semibold text-slate-800">
            Create a customer payment link for an extra fee
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-600">
              Reason
              <select
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900"
              >
                {FEE_REASONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Amount (£)
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900"
                placeholder="e.g. 75"
                required
              />
            </label>
          </div>
          {reasonCode === 'other' ? (
            <label className="block text-xs text-slate-600">
              Charge label
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900"
                placeholder="Describe the charge"
              />
            </label>
          ) : null}
          <label className="block text-xs text-slate-600">
            Customer email (for payment link)
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900"
              required
            />
          </label>
          <label className="block text-xs text-slate-600">
            Notes (optional)
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900"
              placeholder="Internal note or message for the charge"
            />
          </label>
          {error ? <p className="text-xs font-medium text-red-700">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            {busy ? 'Creating…' : 'Create charge + payment link'}
          </button>
        </form>
      ) : null}

      {lastPaymentLink ? (
        <PaymentLinkSharePanel
          paymentLink={lastPaymentLink}
          customerEmail={email}
          customerName={customerName}
          bookingReference={quoteRef}
          approvedAmount={lastApprovedAmount}
        />
      ) : null}

      {rows.length === 0 && !showForm ? null : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {rows.map((req) => {
            const itemLines = formatItemLines(req.addedItems)
            const amt = req.approvedAmount ?? req.estimatedAmount
            const isPaid = req.status === 'paid'
            const isRefused = req.status === 'declined'
            const payRef = paymentRef(req)
            const link = req.stripePaymentLink || ''

            return (
              <li key={req.id} className="min-w-0 px-3 py-3 text-sm">
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-slate-900">{money(amt)}</p>
                    {req.addedVolumeM3 ? (
                      <span className="text-xs text-slate-500">{req.addedVolumeM3} m³</span>
                    ) : null}
                    {isPaid ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-900">
                        Paid
                      </span>
                    ) : null}
                    {isRefused ? (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-900">
                        Refused
                      </span>
                    ) : null}
                    {!isPaid && !isRefused ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
                        {STATUS_LABELS[req.status] || req.status}
                      </span>
                    ) : null}
                  </div>

                  <p className="text-xs text-slate-500">
                    {req.createdAt ? new Date(req.createdAt).toLocaleString() : '—'}
                  </p>

                  {isPaid && req.paidAt ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                        Payment received
                      </p>
                      <p className="mt-1 text-xs text-emerald-800">
                        {money(amt)} paid on {new Date(req.paidAt).toLocaleString()}
                      </p>
                      {payRef ? (
                        <p className="mt-1 text-[11px] text-emerald-700">Stripe ref: {payRef}</p>
                      ) : null}
                    </div>
                  ) : null}

                  {!isPaid && link ? (
                    <PaymentLinkSharePanel
                      paymentLink={link}
                      customerEmail={req.customerEmail || email}
                      customerName={req.customerName || customerName}
                      bookingReference={req.bookingReference || quoteRef}
                      approvedAmount={amt}
                    />
                  ) : null}

                  {itemLines.length > 0 ? (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Charge for
                      </p>
                      <ul className="mt-1 list-inside list-disc text-xs text-slate-700">
                        {itemLines.map((line, idx) => (
                          <li key={idx}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {req.customerEmail ? (
                    <p className="break-all text-xs text-slate-600">{req.customerEmail}</p>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

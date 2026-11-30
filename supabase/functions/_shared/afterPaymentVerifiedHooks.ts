/**
 * Call from verify-payment-intent / stripe-webhook after quote payment is confirmed.
 * Sends idempotent admin "New Booking Confirmed" email via Resend.
 */

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import type Stripe from 'npm:stripe@14.21.0'
import { sendAdminBookingNotificationIfNeeded } from './adminAvailableJobNotification.ts'
import { scheduleBookingConfirmedAfterCardPayment } from './jobCustomerNotify.ts'

export async function runAfterPaymentVerifiedHooks(params: {
  supabase: SupabaseClient
  paymentIntent?: Stripe.PaymentIntent | null
  quoteId?: string | null
}) {
  const pi = params.paymentIntent
  if (pi && pi.status !== 'succeeded') {
    return { admin_notify: { ok: true, skipped: true, reason: 'payment_not_succeeded' } }
  }

  const adminNotify = await sendAdminBookingNotificationIfNeeded({
    supabase: params.supabase,
    quoteId: params.quoteId ?? null,
    paymentIntentId: pi?.id ?? null,
    stripePaymentIntent: pi ?? null,
  })

  // Same automatic path as other paid jobs: queue "Your booking is confirmed" for the 2-min cron.
  let bookingConfirmedQueue: Awaited<ReturnType<typeof scheduleBookingConfirmedAfterCardPayment>> | null = null
  if (params.quoteId) {
    bookingConfirmedQueue = await scheduleBookingConfirmedAfterCardPayment(params.supabase, params.quoteId)
  }

  return { admin_notify: adminNotify, booking_confirmed_queue: bookingConfirmedQueue }
}

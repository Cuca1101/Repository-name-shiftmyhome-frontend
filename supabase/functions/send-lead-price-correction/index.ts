import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { sendResendEmail } from '../_shared/resendClient.ts'
import { emailLogoLinkHtml } from '../_shared/emailLogo.ts'
import { recoveryUrls } from '../_shared/quoteRecoveryEmail.ts'
import { formatDateUK } from '../_shared/formatDateUK.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function esc(v: unknown) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function money(n: unknown) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '—'
  return `£${v.toFixed(2)}`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  if (!supabaseUrl || !serviceKey) return json({ ok: false, error: 'server_misconfigured' }, 503)

  const auth = req.headers.get('Authorization') || ''
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  const cron = (Deno.env.get('CRON_SECRET') || Deno.env.get('QUOTE_RECOVERY_CRON_SECRET') || '').trim()
  const authorized =
    (cron && bearer === cron) ||
    (serviceKey && bearer === serviceKey) ||
    (bearer && bearer.length > 40)
  if (!authorized) return json({ ok: false, error: 'unauthorized' }, 401)

  const body = await req.json().catch(() => ({}))
  const leadId = String(body?.lead_id || '').trim()
  const previousTotal = Number(body?.previous_total)
  if (!leadId) return json({ ok: false, error: 'missing_lead_id' }, 400)

  const supabase = createClient(supabaseUrl, serviceKey)
  const { data: lead, error } = await supabase.from('customer_leads').select('*').eq('id', leadId).maybeSingle()
  if (error || !lead) return json({ ok: false, error: error?.message || 'lead_not_found' }, 404)

  const to = String(lead.customer_email || '').trim()
  if (!to) return json({ ok: false, error: 'missing_email' }, 400)

  const name = String(lead.customer_name || 'there').trim() || 'there'
  const quoteRef = String(lead.quote_ref || lead.lead_ref || '').trim()
  const newTotal =
    lead.agreed_price != null && Number.isFinite(Number(lead.agreed_price))
      ? Number(lead.agreed_price)
      : lead.estimated_total != null && Number.isFinite(Number(lead.estimated_total))
        ? Number(lead.estimated_total)
        : Number(lead.calculated_total)
  const oldTotal = Number.isFinite(previousTotal) ? previousTotal : null
  const token = String(lead.resume_token || '').trim()
  const { resumeUrl, payUrl } = token
    ? recoveryUrls(token)
    : { resumeUrl: 'https://www.shiftmyhome.co.uk/quote', payUrl: 'https://www.shiftmyhome.co.uk/quote' }
  const moveDate = lead.move_date ? formatDateUK(String(lead.move_date)) : '—'

  const subject = `Updated quote price — ${quoteRef || 'ShiftMyHome'}`
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
        <tr><td style="padding:24px 28px 8px;">${emailLogoLinkHtml()}</td></tr>
        <tr><td style="padding:8px 28px 4px;">
          <p style="margin:0;font-size:20px;font-weight:700;color:#0f172a;">We’ve corrected your quote price</p>
          <p style="margin:12px 0 0;font-size:15px;line-height:1.55;color:#334155;">Hi ${esc(name)},</p>
          <p style="margin:12px 0 0;font-size:15px;line-height:1.55;color:#334155;">
            We’re sorry — there was a pricing error on your ShiftMyHome quote
            <strong>${esc(quoteRef || 'quote')}</strong>. We’ve updated it with the correct total.
          </p>
        </td></tr>
        <tr><td style="padding:16px 28px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0;">
            <tr><td style="padding:16px 18px;">
              ${
                oldTotal != null
                  ? `<p style="margin:0 0 8px;font-size:14px;color:#64748b;">Previous (incorrect): <span style="text-decoration:line-through;">${esc(money(oldTotal))}</span></p>`
                  : ''
              }
              <p style="margin:0;font-size:14px;color:#64748b;">Correct total now</p>
              <p style="margin:4px 0 0;font-size:28px;font-weight:700;color:#0f172a;">${esc(money(newTotal))}</p>
              <p style="margin:14px 0 0;font-size:13px;color:#64748b;line-height:1.45;">
                ${esc(lead.service_type || 'Move')} · ${esc(moveDate)}<br/>
                From: ${esc(lead.pickup_address || '—')}<br/>
                To: ${esc(lead.delivery_address || '—')}
              </p>
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:8px 28px 24px;" align="center">
          <a href="${esc(payUrl)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:14px 22px;border-radius:10px;">Pay the correct total</a>
          <p style="margin:14px 0 0;font-size:13px;color:#64748b;">
            Or <a href="${esc(resumeUrl)}" style="color:#0f766e;font-weight:600;">review your quote</a> first.
          </p>
        </td></tr>
        <tr><td style="padding:0 28px 24px;">
          <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">
            Sorry again for the mix-up. If you have any questions, just reply to this email.
          </p>
          <p style="margin:16px 0 0;font-size:13px;color:#94a3b8;">ShiftMyHome</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`

  const text = [
    `Hi ${name},`,
    '',
    `We’re sorry — there was a pricing error on your ShiftMyHome quote ${quoteRef || ''}.`,
    oldTotal != null ? `Previous (incorrect): ${money(oldTotal)}` : '',
    `Correct total now: ${money(newTotal)}`,
    '',
    `Pay: ${payUrl}`,
    `Review quote: ${resumeUrl}`,
    '',
    'ShiftMyHome',
  ]
    .filter(Boolean)
    .join('\n')

  const sent = await sendResendEmail({
    to,
    subject,
    html,
    text,
    idempotencyKey: `price-correction:${leadId}:${money(newTotal)}`,
    logTag: 'price-correction',
  })

  if (!sent.ok) {
    return json({ ok: false, error: sent.error || 'send_failed', skipped: sent.skipped }, 502)
  }

  const now = new Date().toISOString()
  await supabase.from('customer_lead_notifications').insert({
    customer_lead_id: lead.id,
    event_key: 'quote_price_correction',
    event_label: 'Customer: quote price correction',
    channel: 'email',
    recipient_email: to,
    provider_message_id: sent.resendId || null,
    delivery_status: 'sent',
    payload: {
      subject,
      html,
      quote_ref: quoteRef || null,
      previous_total: oldTotal,
      corrected_total: newTotal,
      captured_at: now,
    },
    sent_at: now,
  })

  return json({
    ok: true,
    resendId: sent.resendId || null,
    to,
    corrected_total: newTotal,
    previous_total: oldTotal,
  })
})

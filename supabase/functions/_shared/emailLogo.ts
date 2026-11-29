/** Gmail-safe wordmark. The website file is a JPEG labelled as PNG, so inboxes hide it. */
export const EMAIL_LOGO_URL =
  'https://msjhkfdqogymkartariq.supabase.co/storage/v1/object/public/website/brand/shiftmyhome-email-logo.png'

export const EMAIL_HOME_URL = 'https://www.shiftmyhome.co.uk'

export function emailLogoLinkHtml() {
  return `<a href="${EMAIL_HOME_URL}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;"><img src="${EMAIL_LOGO_URL}" width="170" alt="ShiftMyHome" style="display:block;width:170px;max-width:100%;height:auto;border:0;outline:none;" /></a>`
}

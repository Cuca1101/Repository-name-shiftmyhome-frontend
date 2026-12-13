import {
  quoteContactFieldSelector,
  scheduleQuoteValidationScroll,
} from './quoteWizardScrollToError'

/**
 * Scroll/focus Step 3 "Your details" (contact) fields on validation.
 * @param {'fullName'|'phone'|'email'} [field]
 */
export function scrollToStep3ContactField(field) {
  scheduleQuoteValidationScroll({
    contactField: field,
    hint: field ? quoteContactFieldSelector(field) : '[data-quote-field="contact-details"]',
  })
}

/**
 * @param {unknown} email
 */
function isValidContactEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())
}

/**
 * Customer quote needs name + phone + email.
 * Admin phone booking only needs name plus phone or email (matches JobDetailsContactSection).
 *
 * @param {Record<string, unknown>} wizard
 * @param {{ flexibleContact?: boolean }} [opts]
 * @returns {boolean}
 */
export function step3ContactDetailsValid(wizard, opts = {}) {
  const nameOk = String(wizard.fullName || '').trim().length > 1
  if (!nameOk) return false
  const phoneOk = String(wizard.phone || '').trim().length > 5
  const emailOk = isValidContactEmail(wizard.email)
  if (opts.flexibleContact) return phoneOk || emailOk
  return phoneOk && emailOk
}

/**
 * @param {Record<string, unknown>} wizard
 * @param {{ flexibleContact?: boolean }} [opts]
 * @returns {{ message: string, field: 'fullName'|'phone'|'email' }}
 */
export function step3ContactDetailsError(wizard, opts = {}) {
  const phoneOk = String(wizard.phone || '').trim().length > 5
  const emailOk = isValidContactEmail(wizard.email)
  if (String(wizard.fullName || '').trim().length <= 1) {
    return { message: 'Please enter your full name.', field: 'fullName' }
  }
  if (opts.flexibleContact) {
    if (!phoneOk && !emailOk) {
      return {
        message: 'Enter a phone number or a valid email (at least one contact method).',
        field: emailOk ? 'phone' : 'email',
      }
    }
    if (String(wizard.email || '').trim() && !emailOk) {
      return { message: 'Enter a valid email address.', field: 'email' }
    }
    if (String(wizard.phone || '').trim() && !phoneOk) {
      return { message: 'Enter a valid phone number.', field: 'phone' }
    }
    return { message: 'Please complete the contact details.', field: 'fullName' }
  }
  if (!phoneOk) {
    return { message: 'Please enter a valid phone number.', field: 'phone' }
  }
  if (!emailOk) {
    return { message: 'Please enter a valid email address.', field: 'email' }
  }
  return { message: 'Please complete your contact details.', field: 'fullName' }
}

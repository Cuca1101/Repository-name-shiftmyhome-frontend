import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { EMAILJS_TEMPLATE_ID_GUIDE, isEmailJsReady } from '../../emailjs.config'
import { fetchPricingSettings } from '../../lib/data/pricingSettingsRepository'
import { onPricingSettingsUpdated } from '../../lib/pricingSettingsEvents'
import { consumeWelcomeBackFlag } from '../../lib/quoteRecoveryResume'
import { parsePackingMaterialQuantities } from '../../lib/packingMaterialsCatalog'
import { applyInstructionEdit, instructionFields } from '../../lib/instructionAuthors'
import { syncSuppliedBoxesIntoInventory } from '../../lib/suppliedBoxesInventory'
import { authenticatedCustomerAccessToken, authenticatedCustomerEmail, getPortalContact } from '../../lib/customerPortalApi'
import { portalContactPrefill } from '../../lib/customerPortalModel'

/** Do not calculate pricing in UI components. Use shared pricing engine only. */
import { createJobRequest } from '../../lib/data/jobsRepository'
import {
  buildQuoteRowFromTemplateParams,
  insertQuoteFromTemplateParams,
} from '../../lib/data/quotesRepository'
import { createPaymentIntent } from '../../lib/stripeCheckout'
import { preloadStripeJs } from '../../lib/stripePromise'
import {
  buildQuoteEmailTemplateParams,
  buildWizardFullSummaryText,
  formatInventoryRowsForEmail,
  formatQuoteBreakdownLines,
  formatWizardArrivalSummary,
  getWizardArrivalTimePayload,
} from '../../lib/emailQuotePayload'
import { reviewDetailsReady } from '../../lib/quoteWizardContactFields'
import {
  scrollToStep3ContactField,
  step3ContactDetailsError,
  step3ContactDetailsValid,
} from '../../lib/quoteWizardStep3ContactScroll'
import {
  QUOTE_ERROR_SCROLL_HINTS,
  resolveStep1ScrollHint,
  resolveStep2ScrollHint,
  scheduleQuoteValidationScroll,
} from '../../lib/quoteWizardScrollToError'
import { isMobileViewport } from '../../lib/arrivalTimeSlots'
import {
  isWizardArrivalValid,
  wizardArrivalErrorMessage,
} from '../../lib/arrivalWizardValidation'
import {
  persistPhotoUploadNotice,
  uploadCustomerQuotePhotos,
} from '../../lib/quotePhotoUpload'
import { customerJobPhotoDedupKey } from '../../lib/data/jobPhotosRepository'
import { MAX_PHOTOS } from './QuoteWizardPhotosField'
import { sendQuoteRequestEmailJs } from '../../utils/sendQuoteRequestEmailJs'
import { buildQuoteEngineInput } from '../../lib/buildQuoteEngineInput'
import { getQuoteCrewRestrictions } from '../../lib/crewPricingRules'
import {
  calculateQuote,
  breakdownToFlatRows,
  resolveDepositAmountGbp,
} from '../../lib/pricingCalculator'
import { isMoveDateOnOrAfterToday, moveDatePastErrorMessage } from '../../lib/moveDateLocal'
import { formatReservationFeeGbp } from '../../lib/quoteReservationFee'
import { QUOTE_STEP2_TRANSITION_DURATION_MS } from '../../lib/quoteStep2Transition'
import { clearQuoteDraft, loadQuoteDraft, saveQuoteDraft } from '../../lib/quoteDraftStorage'
import { resolveWizardBootstrap } from '../../lib/quoteWizardBootstrap'
import { resolveServiceLabel } from '../../lib/normalizeServiceType'
import {
  initialWizardState,
  makeQuoteRef,
  QUOTE_WIZARD_MAX_STEP,
} from '../../lib/quoteWizardDefaults'
import { clearResumeSavedQuote, setActiveQuoteWizardRef, START_FRESH_QUOTE_EVENT } from '../../lib/quoteSessionMode'
import { recheckSavedQuoteResume } from '../../lib/savedQuoteResume'
import {
  activeLockedQuoteTotal,
  buildPriceAffectingFingerprint,
} from '../../lib/quoteResumePriceLock'
import { trackQuoteWizardSnapshot, trackWebsiteLeadEvent } from '../../lib/websiteLeadTracker'
import {
  clearCustomerLeadCache,
  markCustomerLeadPaymentStarted,
  syncCustomerLeadFromWizard,
} from '../../lib/customerLeadTracker'
import { rotateWebsiteLeadSessionId } from '../../lib/websiteLeadSession'
import { applyServicePackageToQuote } from '../../lib/servicePackages'
import { matchRememberedCustomerOffer, payableOfferAmount } from '../../lib/customerOfferApi'
import { JOURNEY_VAN_CAPACITY_M3 } from '../../lib/journeySummary'
import { trackMarketingQuoteSubmit } from '../../lib/marketingPixels'
import { useLocation } from 'react-router-dom'
import { loadAdminPhoneBookingDraft } from '../../lib/adminPhoneBookingDraftStorage'
import {
  canConfirmDeliveryAddress,
  canConfirmPickupAddress,
  resolveWizardMissingAddressCoords,
} from '../../lib/addressConfirmation'
import { fetchDrivingRoute, metersToMiles } from '../../lib/mapboxRouteApi'
import { hasGoogleMapsKey } from '../../lib/googlePlaces'

const QuoteWizardContext = createContext(null)

export function useQuoteWizard() {
  const ctx = useContext(QuoteWizardContext)
  if (!ctx) {
    throw new Error('useQuoteWizard must be used within QuoteWizardProvider')
  }
  return ctx
}

export { makeQuoteRef, initialWizardState } from '../../lib/quoteWizardDefaults'

/**
 * Scroll quote wizard into view (mobile: user often taps Continue at bottom of a long step).
 * @param {{ behavior?: ScrollBehavior }} [opts]
 */
function scrollQuoteWizardIntoView(opts = {}) {
  const behavior = opts.behavior ?? 'smooth'
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const overlay = document.getElementById('admin-phone-booking-overlay')
      const wizardTop = document.getElementById('quote-wizard-top')
      if (overlay && wizardTop && overlay.contains(wizardTop)) {
        overlay.scrollTo({ top: 0, behavior })
        return
      }
      const scrollOpts = { behavior, block: 'start' }
      document.getElementById('quote-step2-transition')?.scrollIntoView(scrollOpts)
      document.querySelector('#quote')?.scrollIntoView(scrollOpts)
      wizardTop?.scrollIntoView(scrollOpts)
      window.scrollTo({ top: 0, behavior })
    })
  })
}

const HAS_MAPBOX_TOKEN = Boolean(import.meta.env.VITE_MAPBOX_TOKEN)

/**
 * Admin uses the same wizard without writing the public quote draft or a customer lead.
 * @param {string} serviceTypeProp
 * @param {string | null | undefined} editQuoteId
 */
function bootstrapAdminWizard(serviceTypeProp, editQuoteId) {
  const fresh = {
    step: 1,
    quoteRef: makeQuoteRef(),
    wizard: initialWizardState(),
    serviceType: resolveServiceLabel(serviceTypeProp) || serviceTypeProp,
    isResumed: false,
    dateWasReset: false,
    leadSessionId: '',
    lockedTotal: null,
    lockedPriceFingerprint: null,
  }
  if (editQuoteId) return fresh
  const draft = loadAdminPhoneBookingDraft()
  if (!draft) return fresh
  return {
    ...fresh,
    step: draft.step,
    quoteRef: draft.quoteRef,
    wizard: draft.wizard,
    serviceType: draft.serviceType || fresh.serviceType,
    dateWasReset: Boolean(draft.dateWasReset),
  }
}

/**
 * Shared quote wizard state for all service routes and the homepage calculator.
 *
 * @param {{ children: import('react').ReactNode, serviceType: string, allowServiceChange?: boolean, mode?: 'customer' | 'admin', adminEditQuoteId?: string | null }} props
 */
export function QuoteWizardProvider({
  children,
  serviceType: serviceTypeProp,
  allowServiceChange = false,
  mode = 'customer',
  adminEditQuoteId = null,
}) {
  const location = useLocation()
  const skipAutosaveRef = useRef(false)
  const draftSnapshotRef = useRef(null)
  const [bootstrap] = useState(() =>
    mode === 'admin' ? bootstrapAdminWizard(serviceTypeProp, adminEditQuoteId) : resolveWizardBootstrap(serviceTypeProp),
  )
  const isResumedRef = useRef(bootstrap.isResumed)
  const lockedTotalRef = useRef(
    bootstrap.isResumed && bootstrap.lockedTotal != null && Number.isFinite(Number(bootstrap.lockedTotal))
      ? Number(bootstrap.lockedTotal)
      : null,
  )
  const lockedFingerprintRef = useRef(
    lockedTotalRef.current != null
      ? bootstrap.lockedPriceFingerprint ||
          buildPriceAffectingFingerprint({
            serviceType: bootstrap.serviceType,
            wizard: bootstrap.wizard,
          })
      : null,
  )
  /** Absorb hydrate noise once settings load — do not unlock before this. */
  const lockRebasedRef = useRef(false)
  const [resumeLockedTotal, setResumeLockedTotal] = useState(
    () =>
      bootstrap.isResumed && bootstrap.lockedTotal != null && Number.isFinite(Number(bootstrap.lockedTotal))
        ? Number(bootstrap.lockedTotal)
        : null,
  )
  const addressBaselineRef = useRef(
    isResumedRef.current
      ? {
          pickup: String(bootstrap.wizard.pickupAddress || '').trim(),
          delivery: String(bootstrap.wizard.deliveryAddress || '').trim(),
        }
      : null,
  )
  const funnelTrackedRef = useRef(false)
  const savedDraftTrackedRef = useRef(false)
  const customerLeadStatusRef = useRef('new_lead')

  const [step, setStep] = useState(bootstrap.step)
  const [quoteRef, setQuoteRef] = useState(bootstrap.quoteRef)
  const [wizard, setWizard] = useState(bootstrap.wizard)
  const accountPrefillRef = useRef(false)
  const [serviceType, setServiceType] = useState(bootstrap.serviceType)
  const [settings, setSettings] = useState(null)
  const [loadingSettings, setLoadingSettings] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [payLoading, setPayLoading] = useState(false)
  const [payError, setPayError] = useState('')
  const [cardPayment, setCardPayment] = useState(null)
  const [feedback, setFeedback] = useState({ type: null, text: '' })
  const [lastQuoteData, setLastQuoteData] = useState(null)
  const [quotePhotoFiles, setQuotePhotoFiles] = useState([])
  const pendingStepScrollRef = useRef(false)
  const stepTransitionTimerRef = useRef(null)
  const [quoteStepTransitionLoading, setQuoteStepTransitionLoading] = useState(false)

  const clearStepTransitionTimer = useCallback(() => {
    if (stepTransitionTimerRef.current != null) {
      window.clearTimeout(stepTransitionTimerRef.current)
      stepTransitionTimerRef.current = null
    }
  }, [])

  useEffect(() => () => clearStepTransitionTimer(), [clearStepTransitionTimer])

  useEffect(() => {
    if (mode === 'admin') return undefined
    if (bootstrap.isResumed || accountPrefillRef.current) return undefined
    const params = new URLSearchParams(window.location.search)
    const internalBooking = window.location.pathname === '/portal/book'
    const fromAccount = internalBooking || params.get('from') === 'account'
    const customerId = params.get('customer') || ''
    let cancelled = false
    authenticatedCustomerEmail()
      .then(async (accountEmail) => {
        if (cancelled) return
        if (!accountEmail && !fromAccount) return
        const contact = fromAccount
          ? await getPortalContact(
              internalBooking && customerId ? { mode: 'admin', customerId } : undefined,
            ).catch(() => null)
          : null
        if (cancelled) return
        accountPrefillRef.current = true
        setWizard((current) => {
          const next = contact ? portalContactPrefill(current, contact) : { ...current }
          const lockedEmail = String(contact?.email || accountEmail || '').trim()
          if (internalBooking && lockedEmail) next.email = lockedEmail
          else if (accountEmail) next.email = accountEmail
          return next
        })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [bootstrap.isResumed, mode])

  useEffect(() => {
    if (mode === 'admin') return
    preloadStripeJs()
  }, [mode])

  useEffect(() => {
    if (mode === 'admin') return
    if (step >= 4) preloadStripeJs()
  }, [step, mode])

  useEffect(() => {
    if (!bootstrap.dateWasReset) return
    setFeedback({
      type: 'warning',
      text: 'Your saved move date has passed. Please choose a new date on step 1 before continuing.',
    })
    scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.moveDate })
  }, [bootstrap.dateWasReset])

  useEffect(() => {
    if (!bootstrap.isResumed) return
    if (!consumeWelcomeBackFlag()) return
    const locked =
      bootstrap.lockedTotal != null && Number.isFinite(Number(bootstrap.lockedTotal))
        ? Number(bootstrap.lockedTotal)
        : null
    setFeedback({
      type: 'success',
      text:
        locked != null
          ? `Welcome back! We've restored your quote at £${locked.toFixed(2)} — unchanged unless you edit move details.`
          : "Welcome back! We've restored your quote exactly where you left it.",
    })
  }, [bootstrap.isResumed, bootstrap.lockedTotal])

  const addQuotePhotos = useCallback((fileList) => {
    const incoming = Array.from(fileList).filter(
      (f) => f instanceof File && f.size > 0 && String(f.type || '').startsWith('image/'),
    )
    if (!incoming.length) return
    setQuotePhotoFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}|${f.size}|${f.lastModified}`))
      const merged = [...prev]
      for (const f of incoming) {
        const key = `${f.name}|${f.size}|${f.lastModified}`
        if (!seen.has(key)) {
          seen.add(key)
          merged.push(f)
        }
      }
      return merged.slice(0, MAX_PHOTOS)
    })
  }, [])

  const removeQuotePhotoAt = useCallback((index) => {
    setQuotePhotoFiles((prev) => prev.filter((_, i) => i !== index))
  }, [])

  const clearQuotePhotos = useCallback(() => {
    setQuotePhotoFiles([])
  }, [])

  useEffect(() => {
    if (!allowServiceChange) {
      setServiceType(resolveServiceLabel(serviceTypeProp))
    }
  }, [serviceTypeProp, allowServiceChange])

  useEffect(() => {
    if (funnelTrackedRef.current) return
    funnelTrackedRef.current = true
    trackWebsiteLeadEvent(isResumedRef.current ? 'saved_quote_resumed' : 'quote_started', {
      quoteRef,
      serviceType: bootstrap.serviceType,
      step,
      returnPath: location.pathname,
    })
    void syncCustomerLeadFromWizard({
      step,
      quoteRef,
      serviceType: bootstrap.serviceType,
      wizard,
      estimatedTotal:
        lockedTotalRef.current != null && Number.isFinite(lockedTotalRef.current)
          ? lockedTotalRef.current
          : undefined,
      landingPath: location.pathname || '/quote',
      currentStatus: customerLeadStatusRef.current,
      totalM3: 0,
    }).then((res) => {
      if (res?.status) customerLeadStatusRef.current = String(res.status)
    })
  }, [bootstrap.serviceType, location.pathname, quoteRef, step])

  useEffect(() => {
    if (isResumedRef.current) return
    const pickup = String(wizard.pickupAddress || '').trim()
    const delivery = String(wizard.deliveryAddress || '').trim()
    if (!addressBaselineRef.current) {
      if (pickup.length > 2 || delivery.length > 2) {
        addressBaselineRef.current = { pickup, delivery }
      }
      return
    }
    const base = addressBaselineRef.current
    const pickupChanged = pickup.length > 2 && pickup !== base.pickup
    const deliveryChanged = delivery.length > 2 && delivery !== base.delivery
    if (!pickupChanged && !deliveryChanged) return

    addressBaselineRef.current = { pickup, delivery }
    const nextRef = makeQuoteRef()
    setQuoteRef(nextRef)
    rotateWebsiteLeadSessionId()
    clearCustomerLeadCache()
    customerLeadStatusRef.current = 'new_lead'
    if (pickupChanged) {
      trackWebsiteLeadEvent('pickup_address_changed', {
        quoteRef: nextRef,
        serviceType,
        pickupAddress: pickup,
        deliveryAddress: delivery,
        step,
      })
    }
    if (deliveryChanged) {
      trackWebsiteLeadEvent('dropoff_address_changed', {
        quoteRef: nextRef,
        serviceType,
        pickupAddress: pickup,
        deliveryAddress: delivery,
        step,
      })
    }
    trackWebsiteLeadEvent('new_quote_started', {
      quoteRef: nextRef,
      serviceType,
      source: 'address_change',
    })
  }, [wizard.pickupAddress, wizard.deliveryAddress, serviceType, step])

  useEffect(() => {
    if (!pendingStepScrollRef.current) return
    pendingStepScrollRef.current = false
    scrollQuoteWizardIntoView()
  }, [step])

  useEffect(() => {
    if (!quoteStepTransitionLoading) return
    scrollQuoteWizardIntoView({ behavior: 'auto' })
  }, [quoteStepTransitionLoading])

  useEffect(() => {
    let cancelled = false

    /**
     * @param {{ initial?: boolean }} [opts]
     * Background pricing refreshes must NOT flip loadingSettings — that blanked the
     * whole wizard (white screen) whenever realtime/localStorage fired mid-quote.
     */
    async function loadSettings({ initial = false } = {}) {
      try {
        const s = await fetchPricingSettings()
        if (!cancelled) setSettings(s)
      } catch {
        if (!cancelled && initial) {
          setFeedback({ type: 'error', text: 'Could not load pricing. Refresh and try again.' })
          scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.feedback })
        }
      } finally {
        if (!cancelled && initial) setLoadingSettings(false)
      }
    }

    void loadSettings({ initial: true })
    const unsubscribe = onPricingSettingsUpdated(() => {
      void loadSettings({ initial: false })
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const lineItems = useMemo(
    () =>
      wizard.inventoryLines.map((l) => ({
        name: l.name,
        quantity: l.quantity,
        volumePerUnitM3: l.m3,
        handlingMultiplier: l.mult ?? 1,
        weightType: l.weightType,
        heavyFee: l.heavyFee,
        appliesHeavyHandlingFee: l.heavyFee,
        handlingFeeOverride: l.handlingFeeOverride ?? null,
        specialStairFeePerFloor: l.specialStairFeePerFloor ?? null,
        isCustom: l.isCustom,
      })),
    [wizard.inventoryLines],
  )

  const suppliedBoxKey = [
    wizard.packingMaterials ? '1' : '0',
    wizard.packingMaterialsQuantities?.bubble,
    wizard.packingMaterialsQuantities?.paper,
    wizard.packingMaterialsQuantities?.tape,
    wizard.packingMaterialsQuantities?.mattress,
    wizard.packingMaterialsQuantities?.smallBoxes,
    wizard.packingMaterialsQuantities?.mediumBoxes,
    wizard.packingMaterialsQuantities?.largeBoxes,
    wizard.packingMaterialsQuantities?.extraLargeBoxes,
    wizard.packingApproxBoxes,
    wizard.packingMaterialsDetail,
  ].join('|')

  useEffect(() => {
    setWizard((current) => {
      const quantities = current.packingMaterials ? parsePackingMaterialQuantities(current) : {}
      const nextLines = syncSuppliedBoxesIntoInventory(current.inventoryLines, quantities)
      const nextInstructions = applyInstructionEdit(current, { quantities, actor: 'customer' })
      const linesSame = JSON.stringify(current.inventoryLines || []) === JSON.stringify(nextLines)
      const notesSame =
        String(current.specialInstructions || '') === nextInstructions.specialInstructions &&
        String(current.customerSpecialInstructions ?? '') === nextInstructions.customer &&
        String(current.adminSpecialInstructions ?? '') === nextInstructions.admin &&
        String(current.supplyNoteAuthor || '') === nextInstructions.supplyAuthor
      if (linesSame && notesSame) return current
      return { ...current, inventoryLines: nextLines, ...instructionFields(nextInstructions) }
    })
  }, [suppliedBoxKey])

  const heavyItemCount = useMemo(() => {
    let n = 0
    for (const l of wizard.inventoryLines) {
      if (l.weightType === 'heavy') n += l.quantity
    }
    return n
  }, [wizard.inventoryLines])

  const totalM3 = useMemo(() => {
    let t = 0
    for (const l of wizard.inventoryLines) {
      t += l.quantity * l.m3
    }
    return Math.round(t * 100) / 100
  }, [wizard.inventoryLines])

  const crewRestrictions = useMemo(
    () => getQuoteCrewRestrictions({ serviceType, heavyItemCount }),
    [serviceType, heavyItemCount],
  )

  useEffect(() => {
    // Never bump crew while a recovered quote total is locked — that caused £65→£85.
    if (resumeLockedTotal != null) return
    if (!crewRestrictions.oneManAllowed && Number(wizard.crewSize) === 1) {
      setWizard((w) => ({ ...w, crewSize: 2 }))
    }
  }, [crewRestrictions.oneManAllowed, wizard.crewSize, resumeLockedTotal])

  // After pricing settings load, re-baseline the fingerprint to the hydrated wizard so
  // Mapbox/arrival/floor coercion cannot immediately unlock the saved email total.
  useEffect(() => {
    if (lockedTotalRef.current == null || !settings) return
    if (lockRebasedRef.current) return
    lockRebasedRef.current = true
    lockedFingerprintRef.current = buildPriceAffectingFingerprint({ serviceType, wizard })
    setResumeLockedTotal(Number(lockedTotalRef.current))
  }, [settings, serviceType, wizard])

  const breakdown = useMemo(() => {
    if (step < 2 || !settings) return null
    try {
      const live = calculateQuote(
        settings,
        buildQuoteEngineInput({ serviceType, wizard, lineItems, heavyItemCount }),
      )
      const withPackage = (source, baseTotal) => {
        const applied = applyServicePackageToQuote({
          baseTotal,
          packageId: wizard.packageTier || 'standard',
          settings,
          declaredVolumeM3: totalM3,
          vehicleCapacityM3: JOURNEY_VAN_CAPACITY_M3,
        })
        return {
          ...source,
          quoteBaseTotal: applied.baseTotal,
          servicePackageId: applied.packageId,
          servicePackageName: applied.displayName,
          servicePackageFee: applied.fee,
          servicePackageUpgradeLabel: applied.upgradeLabel,
          servicePackageSnapshot: applied.snapshot,
          servicePackageBlockedReason: applied.blockedReason,
          estimatedTotal: applied.finalTotal,
        }
      }
      if (lockedTotalRef.current == null) return withPackage(live, live.estimatedTotal)

      const lockedAmount = Math.round(Number(lockedTotalRef.current) * 100) / 100

      // Until rebase runs, always show the saved total (prevents £65→£85 flash).
      if (!lockRebasedRef.current) {
        const base =
          Math.abs(Number(live.estimatedTotal) - lockedAmount) < 0.009 ? live.estimatedTotal : lockedAmount
        return withPackage({ ...live, estimatedTotal: base }, base)
      }

      const locked = activeLockedQuoteTotal(lockedTotalRef.current, lockedFingerprintRef.current, {
        serviceType,
        wizard,
      })
      if (locked != null) {
        return withPackage({ ...live, estimatedTotal: locked }, locked)
      }

      // Customer changed a price-affecting option — drop the lock permanently for this session.
      lockedTotalRef.current = null
      lockedFingerprintRef.current = null
      return withPackage(live, live.estimatedTotal)
    } catch (err) {
      console.error('[QuoteWizard] pricing breakdown failed', err)
      return null
    }
  }, [step, settings, serviceType, wizard, lineItems, heavyItemCount, totalM3])

  const [matchedOffer, setMatchedOffer] = useState(null)
  useEffect(() => {
    if (mode === 'admin' || step < 3 || !breakdown) {
      setMatchedOffer(null)
      return undefined
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      matchRememberedCustomerOffer({ wizard, breakdown, totalM3 })
        .then((offer) => {
          if (!cancelled) setMatchedOffer(offer)
        })
        .catch(() => {
          if (!cancelled) setMatchedOffer(null)
        })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    mode,
    step,
    breakdown,
    totalM3,
    wizard.moveDate,
    wizard.packageTier,
    wizard.pickupAddress,
    wizard.deliveryAddress,
    wizard.arrivalWindow,
    wizard.exactArrivalTime,
    wizard.inventoryLines,
    wizard.specialInstructions,
    wizard.promoCode,
    wizard.crewSize,
  ])

  // Keep React state in sync when lock clears inside breakdown useMemo.
  useEffect(() => {
    const next =
      lockedTotalRef.current != null && Number.isFinite(lockedTotalRef.current)
        ? Number(lockedTotalRef.current)
        : null
    setResumeLockedTotal((prev) => (prev === next ? prev : next))
  }, [breakdown, wizard, serviceType])

  const priceWithoutPromo = useMemo(() => {
    if (step < 2 || !settings) return null
    try {
      const locked = activeLockedQuoteTotal(lockedTotalRef.current, lockedFingerprintRef.current, {
        serviceType,
        wizard,
      })
      if (locked != null) return locked
      const result = calculateQuote(
        settings,
        buildQuoteEngineInput({
          serviceType,
          wizard,
          lineItems,
          heavyItemCount,
          promoCode: '',
        }),
      )
      return result.estimatedTotal
    } catch (err) {
      console.error('[QuoteWizard] price without promo failed', err)
      return null
    }
  }, [step, settings, serviceType, wizard, lineItems, heavyItemCount])

  const estimatedTotalForDraft =
    breakdown?.estimatedTotal != null && Number.isFinite(breakdown.estimatedTotal)
      ? breakdown.estimatedTotal
      : lockedTotalRef.current != null && Number.isFinite(lockedTotalRef.current)
        ? lockedTotalRef.current
        : null

  useLayoutEffect(() => {
    if (mode === 'admin') return undefined
    setActiveQuoteWizardRef(quoteRef)
    return () => setActiveQuoteWizardRef('')
  }, [quoteRef, mode])

  useEffect(() => {
    if (mode === 'admin') return undefined
    const flushDraft = () => {
      if (skipAutosaveRef.current) return
      const snap = draftSnapshotRef.current
      if (!snap) return
      saveQuoteDraft(snap)
    }
    window.addEventListener('pagehide', flushDraft)
    return () => {
      window.removeEventListener('pagehide', flushDraft)
      flushDraft()
    }
  }, [mode])

  useEffect(() => {
    if (mode === 'admin') return undefined
    if (skipAutosaveRef.current) return undefined
    const hasProgress =
      isResumedRef.current ||
      step > 1 ||
      String(wizard.pickupAddress || '').trim().length > 2 ||
      String(wizard.deliveryAddress || '').trim().length > 2 ||
      String(wizard.moveDate || '').trim().length > 0 ||
      (Array.isArray(wizard.inventoryLines) && wizard.inventoryLines.length > 0) ||
      String(wizard.fullName || '').trim().length > 1 ||
      String(wizard.phone || '').trim().length > 5 ||
      String(wizard.email || '').trim().length > 3
    if (!hasProgress) {
      draftSnapshotRef.current = null
      return undefined
    }

    const returnPath =
      location.pathname && location.pathname !== '/' ? location.pathname : '/quote'
    const lockedStillActive = activeLockedQuoteTotal(
      lockedTotalRef.current,
      lockedFingerprintRef.current,
      { serviceType, wizard },
    )
    const draftPayload = {
      step,
      quoteRef,
      serviceType,
      returnPath,
      wizard,
      estimatedTotal: estimatedTotalForDraft,
      lockedTotal: lockedStillActive,
      lockedPriceFingerprint: lockedStillActive != null ? lockedFingerprintRef.current : null,
    }
    draftSnapshotRef.current = draftPayload
    saveQuoteDraft(draftPayload)
    const timer = window.setTimeout(() => {
      if (!savedDraftTrackedRef.current) {
        savedDraftTrackedRef.current = true
        trackWebsiteLeadEvent('saved_quote_created', {
          quoteRef,
          serviceType,
          step,
          returnPath,
        })
      }
      trackQuoteWizardSnapshot({
        step,
        quoteRef,
        serviceType,
        wizard,
        estimatedTotal: estimatedTotalForDraft,
        landingPath: returnPath,
        status: step > 1 ? 'step_completed' : 'quote_started',
        allowContactInLead: false,
      })
      // Never sync a null total while resumed — that wipes the email/Pay Now amount.
      void syncCustomerLeadFromWizard({
        step,
        quoteRef,
        serviceType,
        wizard,
        estimatedTotal: estimatedTotalForDraft,
        totalM3,
        servicePackageSnapshot: breakdown?.servicePackageSnapshot || null,
        landingPath: returnPath,
        currentStatus: customerLeadStatusRef.current,
      }).then((res) => {
        if (res?.status) customerLeadStatusRef.current = String(res.status)
      })
    }, 500)
    return () => window.clearTimeout(timer)
  }, [mode, step, quoteRef, serviceType, wizard, location.pathname, estimatedTotalForDraft, totalM3, breakdown])

  useEffect(() => {
    if (mode === 'admin') return
    if (step <= 1) return
    trackWebsiteLeadEvent(`quote_step_${step}`, {
      quoteRef,
      serviceType,
      step,
      estimatedTotal: estimatedTotalForDraft,
      returnPath: location.pathname,
    })
    trackWebsiteLeadEvent('step_completed', {
      quoteRef,
      serviceType,
      step,
      estimatedTotal: estimatedTotalForDraft,
      returnPath: location.pathname,
    })
    void syncCustomerLeadFromWizard({
      step,
      quoteRef,
      serviceType,
      wizard,
      estimatedTotal: estimatedTotalForDraft,
      totalM3,
      landingPath: location.pathname || '/quote',
      currentStatus: customerLeadStatusRef.current,
    }).then((res) => {
      if (res?.status) customerLeadStatusRef.current = String(res.status)
    })
  }, [mode, step])

  const customSizeM3 = settings?.customSizeM3

  const handleDistanceFromRoute = useCallback((payload) => {
    if (payload?.type === 'ok' && typeof payload.miles === 'number') {
      const durationSeconds =
        typeof payload.durationSeconds === 'number' && payload.durationSeconds > 0
          ? payload.durationSeconds
          : null
      setWizard((w) => ({
        ...w,
        distanceMiles: payload.miles,
        mapboxRouteDurationSeconds: durationSeconds,
      }))
      return
    }
    if (payload?.type === 'failed' || payload?.type === 'incomplete') {
      setWizard((w) => ({ ...w, mapboxRouteDurationSeconds: null }))
    }
  }, [])

  const canGoNext = useCallback(
    (w = wizard) => {
      if (step === 1) {
        const textOk =
          String(w.pickupAddress || '').trim().length > 2 &&
          String(w.deliveryAddress || '').trim().length > 2
        const addressesOk =
          !HAS_MAPBOX_TOKEN ||
          (canConfirmPickupAddress(w, true) && canConfirmDeliveryAddress(w, true))
        const coordsPending =
          HAS_MAPBOX_TOKEN &&
          (w.pickupLng == null ||
            w.pickupLat == null ||
            w.deliveryLng == null ||
            w.deliveryLat == null)
        const distanceOk =
          Number(w.distanceMiles) > 0 || (coordsPending && addressesOk)
        const floorsOk = w.pickupFloor != null && w.deliveryFloor != null
        const moveDateOk = Boolean(w.moveDate) && isMoveDateOnOrAfterToday(w.moveDate)
        const arrivalOk = isWizardArrivalValid(w)
        return textOk && addressesOk && floorsOk && moveDateOk && arrivalOk && distanceOk
      }
      if (step === 2) {
        const crewOk = Number(w.crewSize) >= 1 && Number(w.crewSize) <= 4
        return (
          w.inventoryLines.length > 0 &&
          crewOk &&
          step3ContactDetailsValid(w, { flexibleContact: mode === 'admin' })
        )
      }
      // Address confirmation on Review is optional. Customers can pay without it.
      if (step === 3) {
        return mode === 'admin' ? reviewDetailsReady(w, { flexibleContact: true }) : true
      }
      return true
    },
    [step, wizard, mode],
  )

  const next = useCallback(async () => {
    if (quoteStepTransitionLoading) return
    setFeedback({ type: null, text: '' })

    let currentWizard = wizard

    if (step === 1 && (hasGoogleMapsKey() || HAS_MAPBOX_TOKEN)) {
      const needsGeocode =
        currentWizard.pickupLng == null ||
        currentWizard.pickupLat == null ||
        currentWizard.deliveryLng == null ||
        currentWizard.deliveryLat == null

      if (needsGeocode && hasGoogleMapsKey()) {
        const { ok, wizard: resolved, errors } = await resolveWizardMissingAddressCoords(currentWizard)
        if (!ok) {
          const first = errors[0]
          setFeedback({ type: 'error', text: first?.message ?? 'Please check your addresses.' })
          scheduleQuoteValidationScroll({
            hint:
              first?.field === 'deliveryAddress'
                ? QUOTE_ERROR_SCROLL_HINTS.deliveryAddress
                : QUOTE_ERROR_SCROLL_HINTS.pickupAddress,
          })
          return
        }

        if (resolved !== currentWizard) {
          currentWizard = resolved
          setWizard(resolved)
        }
      }

      const token = import.meta.env.VITE_MAPBOX_TOKEN
      if (
        token &&
        !(Number(currentWizard.distanceMiles) > 0) &&
        currentWizard.pickupLng != null &&
        currentWizard.pickupLat != null &&
        currentWizard.deliveryLng != null &&
        currentWizard.deliveryLat != null
      ) {
          const route = await fetchDrivingRoute(
            { lng: currentWizard.pickupLng, lat: currentWizard.pickupLat },
            { lng: currentWizard.deliveryLng, lat: currentWizard.deliveryLat },
            token,
          )
        if (route) {
          const durationSeconds =
            typeof route.durationSeconds === 'number' && route.durationSeconds > 0
              ? route.durationSeconds
              : null
          currentWizard = {
            ...currentWizard,
            distanceMiles: metersToMiles(route.distanceMeters),
            mapboxRouteDurationSeconds: durationSeconds,
          }
          setWizard(currentWizard)
        }
      }
    }

    if (
      step === 1 &&
      wizard.moveDate &&
      !isMoveDateOnOrAfterToday(wizard.moveDate)
    ) {
      setFeedback({ type: 'error', text: moveDatePastErrorMessage(wizard.moveDate) })
      scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.moveDate })
      return
    }
    if (
      step === 2 &&
      wizard.moveDate &&
      !isMoveDateOnOrAfterToday(wizard.moveDate)
    ) {
      setFeedback({ type: 'error', text: moveDatePastErrorMessage(wizard.moveDate) })
      scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.moveDate })
      return
    }
    if (step === 1 && !isWizardArrivalValid(wizard)) {
      const arrivalMsg = wizardArrivalErrorMessage(wizard)
      setFeedback({ type: 'error', text: arrivalMsg })
      scheduleQuoteValidationScroll({
        hint: QUOTE_ERROR_SCROLL_HINTS.arrival,
      })
      return
    }
    if (!canGoNext(currentWizard)) {
      if (step === 2) {
        if (!(Number(currentWizard.crewSize) >= 1 && Number(currentWizard.crewSize) <= 4)) {
          setFeedback({ type: 'error', text: 'Please select a crew size before continuing.' })
          scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.crewSize })
        } else if (currentWizard.inventoryLines.length === 0) {
          setFeedback({ type: 'error', text: 'Add at least one item to your inventory.' })
          scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.inventory })
        } else if (!step3ContactDetailsValid(currentWizard, { flexibleContact: mode === 'admin' })) {
          const { message, field } = step3ContactDetailsError(currentWizard, {
            flexibleContact: mode === 'admin',
          })
          setFeedback({ type: 'error', text: message })
          scrollToStep3ContactField(field)
        } else {
          setFeedback({ type: 'error', text: 'Please complete the required fields.' })
          scheduleQuoteValidationScroll({ hint: resolveStep2ScrollHint(currentWizard) })
        }
      } else if (step === 1) {
        if (
          HAS_MAPBOX_TOKEN &&
          !(Number(currentWizard.distanceMiles) > 0) &&
          currentWizard.pickupLng != null &&
          currentWizard.pickupLat != null &&
          currentWizard.deliveryLng != null &&
          currentWizard.deliveryLat != null
        ) {
          setFeedback({
            type: 'error',
            text: 'Could not calculate the route. Enter the distance manually or check your addresses.',
          })
        } else {
          setFeedback({ type: 'error', text: 'Please complete the required fields.' })
        }
        scheduleQuoteValidationScroll({ hint: resolveStep1ScrollHint(currentWizard) })
      } else if (step === 3) {
        setFeedback({
          type: 'error',
          text:
          mode === 'admin'
            ? 'Add the pickup and drop-off contact details before continuing.'
            : 'Add the pickup and drop-off contact details before continuing to payment.',
        })
        document.getElementById('quote-wizard-address-confirmation')?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        })
      } else {
        setFeedback({ type: 'error', text: 'Please complete the required fields.' })
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.feedback })
      }
      return
    }
    if (step === 2) {
      setQuoteStepTransitionLoading(true)
      scrollQuoteWizardIntoView({ behavior: 'auto' })
      clearStepTransitionTimer()
      stepTransitionTimerRef.current = window.setTimeout(() => {
        stepTransitionTimerRef.current = null
        setQuoteStepTransitionLoading(false)
        pendingStepScrollRef.current = true
        setStep(3)
      }, QUOTE_STEP2_TRANSITION_DURATION_MS)
      return
    }
    pendingStepScrollRef.current = true
    setStep((s) => Math.min(QUOTE_WIZARD_MAX_STEP, s + 1))
  }, [step, wizard, canGoNext, quoteStepTransitionLoading, clearStepTransitionTimer, mode])

  const back = useCallback(() => {
    if (quoteStepTransitionLoading) {
      clearStepTransitionTimer()
      setQuoteStepTransitionLoading(false)
      return
    }
    pendingStepScrollRef.current = true
    setStep((s) => Math.max(1, s - 1))
  }, [quoteStepTransitionLoading, clearStepTransitionTimer])

  const goToStep = useCallback((targetStep) => {
    if (quoteStepTransitionLoading) {
      clearStepTransitionTimer()
      setQuoteStepTransitionLoading(false)
    }
    let n = Math.min(QUOTE_WIZARD_MAX_STEP, Math.max(1, Number(targetStep) || 1))
    if (n >= 3 && !step3ContactDetailsValid(wizard, { flexibleContact: mode === 'admin' })) {
      n = 2
      setFeedback({
        type: 'error',
        text:
          mode === 'admin'
            ? 'Add the customer name plus a phone or email on step 2 before reviewing.'
            : 'Please complete your contact details on step 2 before reviewing your quote.',
      })
      scrollToStep3ContactField('fullName')
    } else {
      setFeedback({ type: null, text: '' })
    }
    pendingStepScrollRef.current = true
    setStep(n)
  }, [wizard, mode, quoteStepTransitionLoading, clearStepTransitionTimer])

  const buildQuotePayloadForSave = useCallback(() => {
    if (!breakdown) return null
    const files = quotePhotoFiles

    const inventoryLines = syncSuppliedBoxesIntoInventory(
      wizard.inventoryLines,
      parsePackingMaterialQuantities(wizard),
    )
    const fullSummaryText = buildWizardFullSummaryText({
      wizard: { ...wizard, inventoryLines },
      serviceType,
      quoteRef,
      breakdown,
      photoFileNames: files.map((f) => f.name),
    })

    const invRowsForParams = inventoryLines.map((l) => ({
      name: l.name,
      quantity: l.quantity,
      volumePerUnitM3: l.m3,
      handlingMultiplier: l.mult ?? 1,
      weightType: l.weightType,
      heavyFee: l.heavyFee,
      appliesHeavyHandlingFee: l.heavyFee,
      handlingFeeOverride: l.handlingFeeOverride ?? null,
      specialStairFeePerFloor: l.specialStairFeePerFloor ?? null,
      isCustom: l.isCustom,
      categoryLabel: l.categoryLabel,
      customSizeBand: l.customSizeBand,
    }))
    const invSummaryForParams = formatInventoryRowsForEmail(invRowsForParams)

    const templateParams = buildQuoteEmailTemplateParams({
      name: wizard.fullName,
      email: wizard.email,
      phone: wizard.phone,
      service: serviceType,
      pickup: wizard.pickupAddress,
      delivery: wizard.deliveryAddress,
      move_date: wizard.moveDate,
      quote_ref: quoteRef,
      details: fullSummaryText,
      inventory: invSummaryForParams,
      pricing: breakdown ? formatQuoteBreakdownLines(breakdown) : '',
      arrival_type: wizard.arrivalWindow === 'exact' ? 'exact' : 'window',
      arrival_time: getWizardArrivalTimePayload(wizard),
    })

    const extras = {
      arrival_window: formatWizardArrivalSummary(wizard),
      distance_miles: Number(wizard.distanceMiles) || 0,
      crew_size: Number(wizard.crewSize) || null,
      vehicle_size: wizard.vehicleSize ? String(wizard.vehicleSize) : null,
      inventoryLines,
    }

    return { templateParams, extras, fullSummaryText, photoFileNames: files.map((f) => f.name) }
  }, [breakdown, wizard, serviceType, quoteRef, quotePhotoFiles])

  const clearCardPayment = useCallback(() => setCardPayment(null), [])

  /** Upload wizard photos after Stripe payment succeeds (booking already created server-side). */
  const uploadCustomerPhotosAfterPayment = useCallback(
    async (booking = {}) => {
      if (!quotePhotoFiles.length) return { warningMessage: null }
      const ref = String(booking.quoteRef || quoteRef).trim()
      if (!ref) return { warningMessage: null }

      const jobId =
        booking.jobId != null && String(booking.jobId).trim()
          ? String(booking.jobId).trim()
          : null

      const result = await uploadCustomerQuotePhotos({
        files: quotePhotoFiles,
        quoteRef: ref,
        jobId,
      })

      persistPhotoUploadNotice(result)

      setQuotePhotoFiles((prev) =>
        prev.filter((f) => !result.completedFingerprints.has(customerJobPhotoDedupKey(f))),
      )

      if (result.warningMessage) {
        setFeedback({
          type: 'warning',
          text: result.warningMessage,
        })
      }

      return { warningMessage: result.warningMessage }
    },
    [quotePhotoFiles, quoteRef],
  )

  const handlePay = useCallback(
    async (paymentType) => {
      if (paymentType !== 'reservation' && paymentType !== 'full') {
        setPayError('Please select a payment option.')
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.payment })
        return
      }
      if (paymentType === 'full' && !breakdown) {
        setPayError('Your quote total is still calculating. Please wait a moment and try again.')
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.payment })
        return
      }
      if (!isMoveDateOnOrAfterToday(wizard.moveDate)) {
        setPayError(moveDatePastErrorMessage(wizard.moveDate))
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.moveDate })
        return
      }
      if (String(wizard.phone || '').trim().length <= 5) {
        setPayError('Please add your phone number on step 2 before paying.')
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.payment })
        return
      }
      const accountEmail = await authenticatedCustomerEmail()
      const portalAccessToken = accountEmail ? await authenticatedCustomerAccessToken() : ''
      const bookingEmailReady = accountEmail || String(wizard.email || '').trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bookingEmailReady)) {
        setPayError('Please add a valid email on step 2 before paying.')
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.payment })
        return
      }
      let payload
      try {
        payload = buildQuotePayloadForSave()
      } catch (e) {
        setPayError(e?.message ?? 'Could not prepare your quote for payment.')
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.payment })
        return
      }
      if (!payload) {
        setPayError('Please complete your quote details before paying.')
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.payment })
        return
      }

      const isReservation = paymentType === 'reservation'
      const reservationGbp = resolveDepositAmountGbp(settings)
      const agreedOfferTotal = payableOfferAmount(matchedOffer)
      const payableTotal = agreedOfferTotal ?? breakdown?.estimatedTotal
      if (
        isReservation &&
        (payableTotal == null ||
          !Number.isFinite(payableTotal) ||
          payableTotal <= reservationGbp + 0.009)
      ) {
        setPayError(
          `A ${formatReservationFeeGbp(reservationGbp)} reservation is only available when the total is more than ${formatReservationFeeGbp(reservationGbp)}. Please pay in full.`,
        )
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.payment })
        return
      }

      setPayLoading(true)
      setPayError('')
      setCardPayment(null)
      preloadStripeJs()
      try {
        const quote_lead = buildQuoteRowFromTemplateParams(payload.templateParams, payload.extras)
        const bookingEmail = accountEmail || String(wizard.email || '').trim().toLowerCase()
        quote_lead.email = bookingEmail
        quote_lead.estimated_total = breakdown.estimatedTotal
        const offerToken = agreedOfferTotal ? matchedOffer.token : ''
        const chargeGbp = offerToken
          ? isReservation
            ? reservationGbp
            : agreedOfferTotal
          : isReservation
            ? reservationGbp
            : breakdown.estimatedTotal
        const { clientSecret, paymentIntentId } = await createPaymentIntent({
          quote_ref: quoteRef,
          offer_token: offerToken || undefined,
          customer_email: bookingEmail,
          portal_access_token: portalAccessToken || undefined,
          customer_name: String(wizard.fullName || '').trim(),
          service_type: serviceType,
          amount: chargeGbp,
          amount_gbp: chargeGbp,
          base_quote_gbp: breakdown.quoteBaseTotal ?? breakdown.estimatedTotal,
          declared_volume_m3: totalM3,
          service_package: breakdown.servicePackageId || wizard.packageTier || 'standard',
          service_package_snapshot: breakdown.servicePackageSnapshot || null,
          payment_type: isReservation ? 'deposit' : 'full',
          quote_lead,
        })
        const amountLabel = offerToken
          ? isReservation
            ? `${formatReservationFeeGbp(reservationGbp)} deposit, agreed total £${agreedOfferTotal.toFixed(2)}`
            : `£${agreedOfferTotal.toFixed(2)} agreed total`
          : isReservation
            ? `${formatReservationFeeGbp(reservationGbp)} reservation fee`
            : `£${breakdown.estimatedTotal.toFixed(2)} (estimated total)`
        setCardPayment({
          clientSecret,
          paymentIntentId,
          paymentType,
          amountLabel,
        })
        trackWebsiteLeadEvent('payment_started', {
          quoteRef,
          serviceType,
          step,
          estimatedTotal: breakdown?.estimatedTotal,
          customerName: wizard.fullName,
          customerEmail: wizard.email,
          customerPhone: wizard.phone,
          pickupAddress: wizard.pickupAddress,
          deliveryAddress: wizard.deliveryAddress,
        })
        void markCustomerLeadPaymentStarted({
          quoteRef,
          serviceType,
          step,
          wizard,
          estimatedTotal: breakdown?.estimatedTotal,
        }).then((res) => {
          if (res?.status) customerLeadStatusRef.current = String(res.status)
        })
      } catch (e) {
        setPayError(e?.message ?? 'Payment could not start.')
        scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.payment })
      } finally {
        setPayLoading(false)
      }
    },
    [
      breakdown,
      matchedOffer,
      buildQuotePayloadForSave,
      quoteRef,
      wizard.email,
      wizard.fullName,
      wizard.moveDate,
      serviceType,
      settings,
    ],
  )

  const handleSubmit = useCallback(async () => {
    if (!breakdown || !settings) return
    if (!isMoveDateOnOrAfterToday(wizard.moveDate)) {
      setFeedback({ type: 'error', text: moveDatePastErrorMessage(wizard.moveDate) })
      scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.moveDate })
      return
    }
    if (!isEmailJsReady()) {
      setFeedback({
        type: 'error',
        text: EMAILJS_TEMPLATE_ID_GUIDE,
      })
      scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.feedback })
      return
    }

    const payload = buildQuotePayloadForSave()
    if (!payload) return

    setSubmitting(true)
    setFeedback({ type: null, text: '' })
    setLastQuoteData(null)

    const flatRows = breakdownToFlatRows(breakdown).map((r) => ({
      label: r.label,
      amount: r.amount,
    }))
    const priceBreakdownPayload = { rows: flatRows, ...breakdown }

    const { templateParams, extras, fullSummaryText, photoFileNames } = payload

    const priceInputs = {
      serviceType,
      quoteRef,
      wizard,
      arrivalWindow: wizard.arrivalWindow,
      exactArrivalTime: wizard.exactArrivalTime,
      arrival_type: wizard.arrivalWindow === 'exact' ? 'exact' : 'window',
      arrival_time: getWizardArrivalTimePayload(wizard) || null,
      photoFileNames,
    }

    const jobItems = syncSuppliedBoxesIntoInventory(
      wizard.inventoryLines,
      parsePackingMaterialQuantities(wizard),
    ).map((row) => {
      const lineVol = row.quantity * row.m3
      return {
        item_name: row.name,
        library_item_id: row.isCustom ? null : row.catalogId ?? null,
        quantity: row.quantity,
        cubic_metres_per_unit: row.m3,
        line_volume_m3: Math.round(lineVol * 100) / 100,
        is_custom: Boolean(row.isCustom),
        weight_type: row.weightType,
        handling_fee_override: row.handlingFeeOverride ?? null,
        special_stair_fee_per_floor: row.specialStairFeePerFloor ?? null,
      }
    })

    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.debug('EmailJS templateParams:', templateParams)
    }

    try {
      await sendQuoteRequestEmailJs(templateParams, wizard.email)

      setLastQuoteData(structuredClone(templateParams))

      let quoteWarning = null
      try {
        await insertQuoteFromTemplateParams(templateParams, extras)
      } catch (err) {
        const code = err?.code
        const msg = String(err?.message ?? '')
        if (code === '23505' || msg.toLowerCase().includes('duplicate')) {
          quoteWarning = null
        } else {
          quoteWarning = msg || 'Could not save quote lead.'
        }
      }

      let jobWarning = null
      let createdJob = null
      try {
        createdJob = await createJobRequest({
          full_name: wizard.fullName,
          phone: wizard.phone,
          email: wizard.email,
          pickup_address: wizard.pickupAddress,
          delivery_address: wizard.deliveryAddress,
          move_date: wizard.moveDate,
          service_type: serviceType,
          distance_miles: Number(wizard.distanceMiles) || 0,
          total_cubic_metres: breakdown.totalCubicMetres,
          price_breakdown: priceBreakdownPayload,
          price_inputs: priceInputs,
          estimated_total: breakdown.estimatedTotal,
          customer_message: fullSummaryText || null,
          status: 'New',
          job_items: jobItems,
          arrival_type: wizard.arrivalWindow === 'exact' ? 'exact' : 'window',
          arrival_time: getWizardArrivalTimePayload(wizard) || null,
        })
      } catch (err) {
        jobWarning = err?.message || 'Database error'
      }

      let photoWarning = null
      if (quotePhotoFiles.length > 0) {
        const photoResult = await uploadCustomerQuotePhotos({
          files: quotePhotoFiles,
          quoteRef,
          jobId: createdJob?.id ?? null,
        })
        setQuotePhotoFiles((prev) =>
          prev.filter((f) => !photoResult.completedFingerprints.has(customerJobPhotoDedupKey(f))),
        )
        if (photoResult.warningMessage) {
          photoWarning = photoResult.warningMessage
        }
      }

      const backendIssues = [quoteWarning, jobWarning, photoWarning].filter(Boolean)
      setFeedback({
        type: backendIssues.length ? 'warning' : 'success',
        text: backendIssues.length
          ? `Quote emailed. ${backendIssues.join(' ')}`
          : 'Thank you — your quote request was sent. We’ll be in touch shortly.',
      })
      trackWebsiteLeadEvent('quote_completed', {
        quoteRef,
        serviceType,
        step,
        estimatedTotal: breakdown.estimatedTotal,
        customerName: wizard.fullName,
        customerEmail: wizard.email,
        customerPhone: wizard.phone,
        pickupAddress: wizard.pickupAddress,
        deliveryAddress: wizard.deliveryAddress,
      })
      trackMarketingQuoteSubmit({
        quoteRef,
        value: breakdown.estimatedTotal,
        currency: 'GBP',
      })
      skipAutosaveRef.current = true
      draftSnapshotRef.current = null
      clearQuoteDraft()
      rotateWebsiteLeadSessionId()
      clearCustomerLeadCache()
      customerLeadStatusRef.current = 'new_lead'
      setWizard(initialWizardState())
      setQuotePhotoFiles([])
      setQuoteRef(makeQuoteRef())
      setStep(1)
      window.setTimeout(() => {
        skipAutosaveRef.current = false
      }, 600)
    } catch (err) {
      setLastQuoteData(null)
      const msg = err?.text || err?.message || 'Something went wrong.'
      setFeedback({ type: 'error', text: typeof msg === 'string' ? msg : 'Submit failed.' })
      scheduleQuoteValidationScroll({ hint: QUOTE_ERROR_SCROLL_HINTS.feedback })
    } finally {
      setSubmitting(false)
    }
  }, [breakdown, settings, serviceType, quoteRef, wizard, quotePhotoFiles, buildQuotePayloadForSave])

  const resetQuoteWizard = useCallback((options = {}) => {
    const keepSavedDraft = options.keepSavedDraft === true
    skipAutosaveRef.current = true
    draftSnapshotRef.current = null
    clearResumeSavedQuote()
    isResumedRef.current = false
    lockedTotalRef.current = null
    lockedFingerprintRef.current = null
    lockRebasedRef.current = false
    setResumeLockedTotal(null)
    addressBaselineRef.current = null
    savedDraftTrackedRef.current = false
    funnelTrackedRef.current = false
    if (!keepSavedDraft) clearQuoteDraft()
    rotateWebsiteLeadSessionId()
    clearCustomerLeadCache()
    customerLeadStatusRef.current = 'new_lead'
    setWizard(initialWizardState())
    setQuoteRef(makeQuoteRef())
    setStep(1)
    setServiceType(serviceTypeProp)
    setFeedback({ type: null, text: '' })
    setLastQuoteData(null)
    setCardPayment(null)
    setPayError('')
    setQuotePhotoFiles([])
    clearStepTransitionTimer()
    setQuoteStepTransitionLoading(false)
    window.setTimeout(() => {
      skipAutosaveRef.current = false
    }, 600)
  }, [serviceTypeProp, clearStepTransitionTimer])

  useEffect(() => {
    if (mode === 'admin') return undefined
    const onFresh = () => resetQuoteWizard({ keepSavedDraft: true })
    window.addEventListener(START_FRESH_QUOTE_EVENT, onFresh)
    return () => window.removeEventListener(START_FRESH_QUOTE_EVENT, onFresh)
  }, [mode, resetQuoteWizard])

  useEffect(() => {
    if (mode === 'admin' || !isResumedRef.current) return undefined
    let cancelled = false
    const recheck = () => {
      if (document.visibilityState === 'hidden') return
      const draft = loadQuoteDraft()
      if (!draft || draft.quoteRef !== quoteRef) return
      void recheckSavedQuoteResume().then((state) => {
        if (cancelled || state === 'resumable') return
        if (state === 'booked' || state === 'expired' || state === 'closed') {
          resetQuoteWizard()
        }
      })
    }
    recheck()
    document.addEventListener('visibilitychange', recheck)
    window.addEventListener('pageshow', recheck)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', recheck)
      window.removeEventListener('pageshow', recheck)
    }
  }, [mode, quoteRef, resetQuoteWizard])

  const value = {
    mode,
    step,
    setStep,
    quoteRef,
    setQuoteRef,
    wizard,
    setWizard,
    serviceType,
    setServiceType,
    allowServiceChange,
    settings,
    loadingSettings,
    submitting,
    payLoading,
    payError,
    cardPayment,
    clearCardPayment,
    feedback,
    setFeedback,
    lastQuoteData,
    setLastQuoteData,
    quotePhotoFiles,
    addQuotePhotos,
    removeQuotePhotoAt,
    clearQuotePhotos,
    lineItems,
    heavyItemCount,
    totalM3,
    crewRestrictions,
    breakdown,
    matchedOffer,
    resumeLockedTotal,
    priceWithoutPromo,
    depositAmountGbp: settings ? resolveDepositAmountGbp(settings) : 50,
    customSizeM3,
    handleDistanceFromRoute,
    canGoNext,
    quoteStepTransitionLoading,
    next,
    back,
    goToStep,
    buildQuotePayloadForSave,
    handlePay,
    handleSubmit,
    uploadCustomerPhotosAfterPayment,
    resetQuoteWizard,
  }

  return <QuoteWizardContext.Provider value={value}>{children}</QuoteWizardContext.Provider>
}

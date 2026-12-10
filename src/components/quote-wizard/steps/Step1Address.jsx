import { useEffect, useState } from 'react'
import { applyWizardPatch } from '../../../lib/wizardStateUpdate'
import MapboxAddressField from '../MapboxAddressField'
import QuoteStepAddressCard from '../QuoteStepAddressCard'
import FloorSelect, { floorNeedsLiftQuestion } from '../FloorSelect'
import { liftClearPatchForWizard } from '../../../lib/floorAccess'
import { getLocalDateYYYYMMDD } from '../../../lib/moveDateLocal'
import MobileStepTitleWithRef from '../MobileStepTitleWithRef'
import QuoteReferenceCard from '../QuoteReferenceCard'
import MobileStep1AddressCards from '../MobileStep1AddressCards'
import QuoteAccessFields from '../QuoteAccessFields'
import SpecialItemLiftSuitability from '../SpecialItemLiftSuitability'
import Step1ArrivalFields from '../Step1ArrivalFields'
import QuoteMoveDateCalendar from '../QuoteMoveDateCalendar'
import useMobileQuoteLayout from '../../../hooks/useMobileQuoteLayout'

const PROPERTY_TYPES = ['House', 'Flat / apartment', 'Bungalow', 'Commercial', 'Other']

const HAS_MAPBOX = Boolean(import.meta.env.VITE_MAPBOX_TOKEN)
const HAS_ADDRESS_SEARCH =
  Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY) || Boolean(import.meta.env.VITE_MAPBOX_TOKEN)

const input =
  'box-border min-h-[34px] w-full min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm leading-snug text-slate-900 shadow-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25 sm:min-h-[48px] sm:rounded-xl sm:px-4 sm:text-base'
const label = 'mb-0.5 block text-xs font-medium leading-snug text-slate-700 sm:mb-1.5 sm:text-sm'
const field = 'box-border min-w-0 w-full'
const textAreaNoMap = `${input} min-h-[4.75rem] resize-y py-2 sm:min-h-[5.5rem] sm:py-3`
const liftFieldset =
  'box-border min-w-0 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-sm sm:rounded-xl sm:px-4 sm:py-3'
const liftLegend = 'mb-1 block text-xs font-medium leading-snug text-slate-700 sm:mb-2 sm:text-sm'
const liftOption =
  'flex min-h-[34px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-medium leading-snug text-slate-800 transition has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-900 sm:min-h-[40px] sm:gap-2 sm:px-3 sm:text-sm'
const liftRadio = 'h-3.5 w-3.5 shrink-0 border-slate-300 text-brand-600 focus:ring-brand-500 sm:h-4 sm:w-4'

function normalizeDateInputValue(raw) {
  const s = String(raw || '').trim()
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : ''
}

function LiftYesNoField({ legend, name, value, onSelect }) {
  return (
    <fieldset className={liftFieldset}>
      <legend className={liftLegend}>{legend}</legend>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label={legend}>
        <label className={liftOption}>
          <input
            type="radio"
            name={name}
            className={liftRadio}
            checked={value === true}
            onChange={() => onSelect(true)}
          />
          Yes
        </label>
        <label className={liftOption}>
          <input
            type="radio"
            name={name}
            className={liftRadio}
            checked={value === false}
            onChange={() => onSelect(false)}
          />
          No
        </label>
      </div>
    </fieldset>
  )
}

export default function Step1Address({
  data,
  onChange,
  quoteRef,
  serviceType,
  serviceTypeOptions,
  onServiceTypeChange,
  servicePreSelected = false,
  arrivalError = '',
  customerAddressCards = false,
  quotePage = false,
  /** When false, date input has no min (admin edit of existing bookings). */
  restrictMoveDateToTodayOrFuture = true,
}) {
  function set(k, v) {
    const patch = { [k]: v }
    if (k === 'pickupAddress') patch.pickupAddressConfirmed = false
    if (k === 'deliveryAddress') patch.deliveryAddressConfirmed = false
    applyWizardPatch(onChange, patch)
  }

  useEffect(() => {
    if (data.arrivalWindow === 'afternoon') {
      applyWizardPatch(onChange, { arrivalWindow: 'evening' })
    }
  }, [data.arrivalWindow, onChange])

  useEffect(() => {
    const patch = liftClearPatchForWizard(data)
    if (patch) applyWizardPatch(onChange, patch)
  }, [data.pickupFloor, data.deliveryFloor, data.pickupLift, data.deliveryLift, onChange])

  const [serviceExpanded, setServiceExpanded] = useState(false)

  const hasServicePicker =
    typeof onServiceTypeChange === 'function' &&
    Array.isArray(serviceTypeOptions) &&
    serviceTypeOptions.length > 0

  const showFullServicePicker = hasServicePicker && (!servicePreSelected || serviceExpanded)

  function setPickupFloor(v) {
    if (floorNeedsLiftQuestion(v)) {
      applyWizardPatch(onChange, {
        pickupFloor: v,
        pickupLiftSuitableForSpecialItems: null,
      })
      return
    }
    applyWizardPatch(onChange, {
      pickupFloor: v,
      pickupLift: null,
      pickupLiftSuitableForSpecialItems: null,
    })
  }

  function setDeliveryFloor(v) {
    if (floorNeedsLiftQuestion(v)) {
      applyWizardPatch(onChange, {
        deliveryFloor: v,
        deliveryLiftSuitableForSpecialItems: null,
      })
      return
    }
    applyWizardPatch(onChange, {
      deliveryFloor: v,
      deliveryLift: null,
      deliveryLiftSuitableForSpecialItems: null,
    })
  }

  function setPickupLift(v) {
    applyWizardPatch(onChange, {
      pickupLift: v,
      pickupLiftSuitableForSpecialItems: v === true ? data.pickupLiftSuitableForSpecialItems : null,
    })
  }

  function setDeliveryLift(v) {
    applyWizardPatch(onChange, {
      deliveryLift: v,
      deliveryLiftSuitableForSpecialItems: v === true ? data.deliveryLiftSuitableForSpecialItems : null,
    })
  }

  const showPickupLift = floorNeedsLiftQuestion(data.pickupFloor)
  const showDeliveryLift = floorNeedsLiftQuestion(data.deliveryFloor)
  const isMobileLayout = useMobileQuoteLayout()

  return (
    <div data-quote-step="1" className={`box-border w-full min-w-0 ${quotePage ? 'space-y-2 md:space-y-4' : 'space-y-2 sm:space-y-8'}`}>
      <div className={quotePage ? 'hidden' : undefined}>
        <MobileStepTitleWithRef
          title="Address & access"
          quoteRef={quoteRef}
          titleClassName="whitespace-nowrap md:whitespace-normal"
        />
        <p className={`mt-1 text-sm leading-snug text-slate-500 ${quotePage ? '' : 'lg:hidden'}`}>
          Pickup, delivery and access details.
        </p>
        {quotePage ? null : (
        <p className="mt-1 hidden text-sm text-slate-600 lg:block">
          Where we’re collecting from and delivering to, plus access for planning.
        </p>
        )}
        {HAS_ADDRESS_SEARCH && !customerAddressCards && (
          <p className="mt-2 hidden text-sm text-slate-600 lg:block">
            Use the address search and <strong className="font-semibold text-slate-800">select a suggestion</strong>{' '}
            for each location so we can plot the route and distance.
          </p>
        )}
        {HAS_ADDRESS_SEARCH && !customerAddressCards && (
          <p className="mt-2 text-sm leading-snug text-slate-600 lg:hidden">
            Use address search and <strong className="font-semibold text-slate-800">select a suggestion</strong> for
            each location to plot the route.
          </p>
        )}
      </div>

      {hasServicePicker && servicePreSelected && !serviceExpanded && (
        <div className="flex items-center gap-2 text-sm" data-quote-field="service-type">
          <span className="font-medium text-slate-600">Service:</span>
          <span className="font-semibold text-slate-900">{serviceType}</span>
          <button
            type="button"
            onClick={() => setServiceExpanded(true)}
            className="text-xs font-semibold text-brand-600 hover:text-brand-800"
          >
            Change
          </button>
        </div>
      )}

      {showFullServicePicker && (
        <div
          className={quotePage ? 'quote-service-card' : 'rounded-xl border border-brand-100 bg-brand-50/60 p-3 sm:rounded-2xl sm:p-5'}
          data-quote-field="service-type"
        >
          <label className={quotePage ? 'mb-1 block text-xs font-medium leading-none text-slate-600' : label} htmlFor="quote-service-type">
            Service type
          </label>
          <select
            id="quote-service-type"
            value={serviceType ?? serviceTypeOptions[0]}
            onChange={(e) => onServiceTypeChange(e.target.value)}
            className={quotePage ? 'quote-service-select' : input}
          >
            {serviceTypeOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <p className={quotePage ? 'mt-1 text-[11px] leading-tight text-slate-500' : 'mt-2 text-xs text-slate-600'}>
            Your live price updates on the review step when you change service or details.
          </p>
        </div>
      )}

      {isMobileLayout ? (
        <MobileStep1AddressCards
          data={data}
          onChange={onChange}
          set={set}
          hasMapbox={HAS_ADDRESS_SEARCH}
          arrivalError={arrivalError}
          showPickupLift={showPickupLift}
          showDeliveryLift={showDeliveryLift}
          customerAddressCards={customerAddressCards}
          quotePage={quotePage}
          quoteRef={quoteRef}
        />
      ) : (
        <div className="quote-step-address-frame min-w-0">
        <div className={`quote-step-address-grid ${quotePage ? 'grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5' : 'grid xl:grid-cols-2 xl:gap-x-8 xl:gap-y-6 xl:items-start'}`}>
        {customerAddressCards ? (
          <>
            <div className="min-w-0 space-y-4">
            <QuoteStepAddressCard
              tone="pickup"
              title="Pickup address"
              helper={quotePage ? '' : 'Include the house number and street.'}
              placeholder={quotePage ? 'Enter pickup address' : 'Enter pickup postcode or address'}
              quotePage={quotePage}
              address={data.pickupAddress}
              houseNumber={data.pickupHouseNumber}
              apartment={data.pickupApartment}
              lng={data.pickupLng}
              lat={data.pickupLat}
              addressKey="pickupAddress"
              lngKey="pickupLng"
              latKey="pickupLat"
              confirmedKey="pickupAddressConfirmed"
              propertyValue={data.pickupPropertyType}
              onChange={onChange}
              onPropertyChange={(value) => set('pickupPropertyType', value)}
            >
              {quotePage ? (
                <QuoteAccessFields
                  floorValue={data.pickupFloor}
                  onFloorChange={setPickupFloor}
                  showLift={showPickupLift}
                  liftId="pickup-lift"
                  liftValue={data.pickupLift}
                  onLiftSelect={setPickupLift}
                />
              ) : null}
            </QuoteStepAddressCard>
            {quotePage ? (
              <SpecialItemLiftSuitability data={data} onChange={onChange} side="pickup" className="mt-3" />
            ) : null}
            {quotePage ? null : (
            <>
            <div className={field} data-quote-field="pickup-access">
              <FloorSelect
                label="Pickup floor"
                value={data.pickupFloor}
                onChange={setPickupFloor}
              />
            </div>
            {showPickupLift ? (
              <div className={field} data-quote-field="pickup-lift">
                <LiftYesNoField
                  legend="Lift at pickup"
                  name="pickupLift"
                  value={data.pickupLift}
                  onSelect={setPickupLift}
                />
              </div>
            ) : null}
            <SpecialItemLiftSuitability data={data} onChange={onChange} side="pickup" />
            </>
            )}
            </div>
            <div className="min-w-0 space-y-4">
            <QuoteStepAddressCard
              tone="delivery"
              title="Delivery address"
              helper={quotePage ? '' : 'Include the house number and street.'}
              placeholder={quotePage ? 'Enter delivery address' : 'Enter delivery postcode or address'}
              quotePage={quotePage}
              address={data.deliveryAddress}
              houseNumber={data.deliveryHouseNumber}
              apartment={data.deliveryApartment}
              lng={data.deliveryLng}
              lat={data.deliveryLat}
              addressKey="deliveryAddress"
              lngKey="deliveryLng"
              latKey="deliveryLat"
              confirmedKey="deliveryAddressConfirmed"
              propertyValue={data.deliveryPropertyType}
              onChange={onChange}
              onPropertyChange={(value) => set('deliveryPropertyType', value)}
            >
              {quotePage ? (
                <QuoteAccessFields
                  floorValue={data.deliveryFloor}
                  onFloorChange={setDeliveryFloor}
                  showLift={showDeliveryLift}
                  liftId="delivery-lift"
                  liftValue={data.deliveryLift}
                  onLiftSelect={setDeliveryLift}
                />
              ) : null}
            </QuoteStepAddressCard>
            {quotePage ? (
              <SpecialItemLiftSuitability data={data} onChange={onChange} side="delivery" className="mt-3" />
            ) : null}
            {quotePage ? null : (
            <>
            <div className={field} data-quote-field="delivery-access">
              <FloorSelect
                label="Delivery floor"
                value={data.deliveryFloor}
                onChange={setDeliveryFloor}
              />
            </div>
            {showDeliveryLift ? (
              <div className={field} data-quote-field="delivery-lift">
                <LiftYesNoField
                  legend="Lift at delivery"
                  name="deliveryLift"
                  value={data.deliveryLift}
                  onSelect={setDeliveryLift}
                />
              </div>
            ) : null}
            <SpecialItemLiftSuitability data={data} onChange={onChange} side="delivery" />
            </>
            )}
            {quotePage ? <QuoteReferenceCard quoteRef={quoteRef} className="lg:hidden" /> : null}
            </div>
          </>
        ) : HAS_ADDRESS_SEARCH ? (
          <>
            <MapboxAddressField
              label="Pickup address"
              markerLetter="A"
              markerClassName="bg-brand-600"
              placeholder="Postcode or street address"
              address={data.pickupAddress}
              lng={data.pickupLng}
              lat={data.pickupLat}
              addressKey="pickupAddress"
              lngKey="pickupLng"
              latKey="pickupLat"
              confirmedKey="pickupAddressConfirmed"
              nextFocusId="deliveryAddress"
              onChange={onChange}
            />
            <MapboxAddressField
              label="Delivery address"
              markerLetter="B"
              markerClassName="bg-emerald-600"
              placeholder="Postcode or street address"
              address={data.deliveryAddress}
              lng={data.deliveryLng}
              lat={data.deliveryLat}
              addressKey="deliveryAddress"
              lngKey="deliveryLng"
              latKey="deliveryLat"
              confirmedKey="deliveryAddressConfirmed"
              nextFocusTarget="move-date"
              onChange={onChange}
            />
          </>
        ) : (
          <>
            <div className={field} data-quote-field="pickup-address">
              <label className={label} htmlFor="pickupAddress-fallback">
                <span className="inline-flex items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand-600 text-[10px] font-bold text-white sm:h-7 sm:w-7 sm:rounded-lg sm:text-xs">
                    A
                  </span>
                  Pickup address
                </span>
              </label>
              <textarea
                id="pickupAddress-fallback"
                required
                rows={3}
                value={data.pickupAddress}
                onChange={(e) => set('pickupAddress', e.target.value)}
                className={textAreaNoMap}
                placeholder="Postcode or full address"
              />
            </div>
            <div className={field} data-quote-field="delivery-address">
              <label className={label} htmlFor="deliveryAddress-fallback">
                <span className="inline-flex items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-600 text-[10px] font-bold text-white sm:h-7 sm:w-7 sm:rounded-lg sm:text-xs">
                    B
                  </span>
                  Delivery address
                </span>
              </label>
              <textarea
                id="deliveryAddress-fallback"
                required
                rows={3}
                value={data.deliveryAddress}
                onChange={(e) => set('deliveryAddress', e.target.value)}
                className={textAreaNoMap}
                placeholder="Postcode or full address"
              />
            </div>
          </>
        )}

        {!customerAddressCards ? (
        <>
        <label className={field}>
          <span className={label}>Pickup property type</span>
          <select
            value={data.pickupPropertyType}
            onChange={(e) => set('pickupPropertyType', e.target.value)}
            className={input}
          >
            {PROPERTY_TYPES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          <span className={label}>Delivery property type</span>
          <select
            value={data.deliveryPropertyType}
            onChange={(e) => set('deliveryPropertyType', e.target.value)}
            className={input}
          >
            {PROPERTY_TYPES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        </>
        ) : null}

        {!customerAddressCards ? (
          <>
        <div className={field} data-quote-field="pickup-access">
          <FloorSelect
            label="Pickup floor"
            value={data.pickupFloor}
            onChange={setPickupFloor}
          />
        </div>
        <div className={field} data-quote-field="delivery-access">
          <FloorSelect
            label="Delivery floor"
            value={data.deliveryFloor}
            onChange={setDeliveryFloor}
          />
        </div>

        {showPickupLift ? (
          <div className={field} data-quote-field="pickup-lift">
            <LiftYesNoField
              legend="Lift at pickup"
              name="pickupLift"
              value={data.pickupLift}
              onSelect={setPickupLift}
            />
          </div>
        ) : null}
        <SpecialItemLiftSuitability data={data} onChange={onChange} side="pickup" />
        {showDeliveryLift ? (
          <div className={field} data-quote-field="delivery-lift">
            <LiftYesNoField
              legend="Lift at delivery"
              name="deliveryLift"
              value={data.deliveryLift}
              onSelect={setDeliveryLift}
            />
          </div>
        ) : null}
        <SpecialItemLiftSuitability data={data} onChange={onChange} side="delivery" />
          </>
        ) : null}

        <div className={quotePage ? 'quote-surface-card' : field} data-quote-field="move-date">
          <span className={label}>Move date</span>
          {quotePage ? (
            <QuoteMoveDateCalendar value={data.moveDate} onChange={(next) => set('moveDate', next)} />
          ) : (
            <input
              type="date"
              required
              {...(restrictMoveDateToTodayOrFuture
                ? { min: getLocalDateYYYYMMDD() }
                : {})}
              value={normalizeDateInputValue(data.moveDate)}
              onChange={(e) => set('moveDate', e.target.value)}
              className={input}
            />
          )}
        </div>

        <div className={quotePage ? 'quote-surface-card' : `${field} col-span-2`} data-quote-field="arrival">
          <Step1ArrivalFields data={data} onChange={onChange} error={arrivalError} />
        </div>

        <label className={quotePage ? 'quote-surface-card' : `${field} col-span-2`}>
          <span className={label}>Distance (miles)</span>
          <input
            type="number"
            min="0"
            step="0.1"
            value={data.distanceMiles === 0 ? '' : data.distanceMiles}
            onChange={(e) => {
              const v = e.target.value
              onChange({
                ...data,
                distanceMiles: v === '' ? 0 : parseFloat(v) || 0,
                mapboxRouteDurationSeconds: null,
              })
            }}
            className={input}
          />
          <span className="mt-1.5 block text-xs leading-relaxed text-slate-500">
            {HAS_MAPBOX
              ? 'Updates automatically when the route is calculated. You can adjust manually if the route cannot be found.'
              : 'Enter the driving distance in miles for your estimate.'}
          </span>
        </label>
        </div>
        </div>
      )}
    </div>
  )
}

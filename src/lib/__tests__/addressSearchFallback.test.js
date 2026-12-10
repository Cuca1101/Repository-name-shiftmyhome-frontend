import assert from 'node:assert/strict'
import { register } from 'node:module'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

register('./esm-extension-loader.mjs', pathToFileURL('./scripts/'))

const { placeFromMapboxFeature } = await import('../addressSearchFallback.js')

test('mapbox feature becomes a place with coords and postcode for pricing', () => {
  const place = placeFromMapboxFeature(
    '12 Carmunnock Road, Glasgow G44 4RF, United Kingdom',
    -4.2631,
    55.8162,
    'address.123',
  )
  assert.equal(place.source, 'mapbox')
  assert.equal(place.houseNumber, '12')
  assert.match(place.street, /Carmunnock/i)
  assert.equal(place.postcode, 'G44 4RF')
  assert.equal(place.lng, -4.2631)
  assert.equal(place.lat, 55.8162)
  assert.ok(place.formattedAddress.includes('Carmunnock'))
  assert.ok(!/United Kingdom/i.test(place.formattedAddress))
})

test('mapbox reverse-style address keeps door number and street for G44 4RF', () => {
  const place = placeFromMapboxFeature(
    '49 Kingswood Drive, Glasgow, G44 4RF, United Kingdom',
    -4.2465,
    55.8242,
    'address.kingswood',
  )
  assert.equal(place.houseNumber, '49')
  assert.match(place.street, /Kingswood Drive/i)
  assert.equal(place.postcode, 'G44 4RF')
})

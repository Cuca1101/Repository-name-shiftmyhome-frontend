import assert from 'node:assert/strict'
import { register } from 'node:module'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

register('./esm-extension-loader.mjs', pathToFileURL('./scripts/'))

const {
  collapseToStreetSuggestions,
  isDirectoryStyleSuggestion,
  listHasStreet,
  suggestionShowsStreet,
} = await import('../ukAddressSearch.js')

test('suggestionShowsStreet accepts door + street labels', () => {
  assert.equal(
    suggestionShowsStreet({
      label: '49 Kingswood Drive, Glasgow, G44 4RF',
      place: { houseNumber: '49', street: 'Kingswood Drive' },
    }),
    true,
  )
  assert.equal(suggestionShowsStreet({ label: 'G44 4RF', place: { street: 'G44 4RF' } }), false)
})

test('listHasStreet requires at least one street-like row', () => {
  assert.equal(listHasStreet([{ label: 'G44 4RF' }]), false)
  assert.equal(listHasStreet([{ label: 'Kingswood Drive, G44 4RF' }]), true)
})

test('directory-style covers snap, ideal, mapbox and place payloads', () => {
  assert.equal(isDirectoryStyleSuggestion({ source: 'snap', place: {} }), true)
  assert.equal(isDirectoryStyleSuggestion({ source: 'ideal', place: {} }), true)
  assert.equal(isDirectoryStyleSuggestion({ source: 'mapbox', place: {} }), true)
  assert.equal(isDirectoryStyleSuggestion({ place: { formattedAddress: 'x' } }), true)
  assert.equal(isDirectoryStyleSuggestion({ prediction: {} }), false)
})

test('collapseToStreetSuggestions drops door numbers and dedupes streets', () => {
  const rows = collapseToStreetSuggestions([
    {
      source: 'snap',
      door: '49',
      main: '49 Kingswood Drive, Glasgow, G44 4RF',
      place: {
        houseNumber: '49',
        street: 'Kingswood Drive',
        town: 'Glasgow',
        postcode: 'G44 4RF',
        formattedAddress: '49 Kingswood Drive, Glasgow, G44 4RF',
      },
    },
    {
      source: 'snap',
      door: '51',
      main: '51 Kingswood Drive, Glasgow, G44 4RF',
      place: {
        houseNumber: '51',
        street: 'Kingswood Drive',
        town: 'Glasgow',
        postcode: 'G44 4RF',
        formattedAddress: '51 Kingswood Drive, Glasgow, G44 4RF',
      },
    },
  ])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].place.houseNumber, '')
  assert.equal(rows[0].door, '')
  assert.equal(rows[0].label, 'Kingswood Drive, Glasgow, G44 4RF')
  assert.match(rows[0].place.street, /Kingswood Drive/i)
})

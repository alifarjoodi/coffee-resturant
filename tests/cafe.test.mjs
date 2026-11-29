import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  availabilityFor,
  basePrice,
  groupMenu,
  menuAvailability,
  menuSort,
  resolveModifiers,
  sanitizeModifierGroups,
} from '../src/cafe.js'
import { categories, products } from './helpers.mjs'

test('availability: menuAvailability first, then tracked inventory', () => {
  assert.equal(menuAvailability({ menuAvailability: 'available' }), 'available')
  assert.equal(menuAvailability({ menuAvailability: 'sold_out', trackInventory: false }), 'sold_out')
  assert.equal(menuAvailability({ menuAvailability: 'unavailable' }), 'unavailable')
  assert.equal(menuAvailability({ trackInventory: true, inventory: 0 }), 'sold_out')
  assert.equal(menuAvailability({ trackInventory: true, inventory: 3 }), 'available')
  // A tracked product with no inventory figure is not unlimited.
  assert.equal(menuAvailability({ trackInventory: true, inventory: null }), 'unavailable')
  assert.equal(menuAvailability({ trackInventory: true }), 'unavailable')
})

test('modifier groups: 999 becomes the option count, retired options are dropped', () => {
  const groups = sanitizeModifierGroups([
    {
      sourceId: 'g1',
      label: 'افزودنی',
      minSelections: 0,
      maxSelections: 999,
      active: true,
      options: [
        { sourceId: 'a', label: 'A', priceDelta: 0, active: true },
        { sourceId: 'b', label: 'B', priceDelta: 100, active: false },
      ],
    },
    { sourceId: 'retired', label: 'قدیمی', minSelections: 0, maxSelections: 1, active: false, options: [{ sourceId: 'x', label: 'X', priceDelta: 0 }] },
    { sourceId: 'empty', label: 'خالی', minSelections: 0, maxSelections: 1, active: true, options: [] },
  ])

  assert.equal(groups.length, 1)
  assert.equal(groups[0].max, 1)
  assert.equal(groups[0].options.length, 1)
  assert.equal(groups[0].required, false)
})

test('modifier groups: a required group is capped by its own options', () => {
  const [group] = sanitizeModifierGroups([
    {
      sourceId: 'milk',
      label: 'شیر',
      minSelections: 1,
      maxSelections: 5,
      active: true,
      options: [
        { sourceId: 'whole', label: 'کامل', priceDelta: 0, active: true },
        { sourceId: 'oat', label: 'جو', priceDelta: 25000, active: true },
      ],
    },
  ])
  assert.equal(group.min, 1)
  assert.equal(group.max, 2)
  assert.equal(group.required, true)
})

test('resolveModifiers: signs, bounds and required groups are enforced', () => {
  const groups = sanitizeModifierGroups(products[0].modifierGroups)

  const ok = resolveModifiers(groups, [
    { groupId: 'grp-milk', optionIds: ['opt-oat'] },
    { groupId: 'grp-extra', optionIds: ['opt-shot'] },
  ])
  assert.equal(ok.ok, true)
  assert.equal(ok.priceDelta, 55000)
  assert.equal(ok.snapshots.length, 2)

  // required group missing
  assert.equal(resolveModifiers(groups, []).ok, false)
  // retired option
  assert.equal(resolveModifiers(groups, [{ groupId: 'grp-milk', optionIds: ['opt-retired'] }]).ok, false)
  // duplicate group
  assert.equal(
    resolveModifiers(groups, [
      { groupId: 'grp-milk', optionIds: ['opt-oat'] },
      { groupId: 'grp-milk', optionIds: ['opt-whole'] },
    ]).ok,
    false,
  )
  // more than the group's own option count would allow
  assert.equal(
    resolveModifiers(groups, [
      { groupId: 'grp-milk', optionIds: ['opt-oat'] },
      { groupId: 'grp-extra', optionIds: ['opt-shot', 'opt-shot'] },
    ]).ok,
    false,
  )
})

test('menuSort: menuOrder then stable source id, never creation order', () => {
  const sorted = menuSort([
    { menuOrder: 2, sourceId: 'b' },
    { menuOrder: 1, sourceId: 'z' },
    { menuOrder: 1, sourceId: 'a' },
  ])
  assert.deepEqual(sorted.map((item) => item.sourceId), ['a', 'z', 'b'])
})

test('groupMenu: POS category order, then item order; uncategorised last', () => {
  const list = products.map((product) => ({
    ...product,
    categoryIds: (product.terms ?? []).map((term) => term.id),
  }))
  const sections = groupMenu(list, categories, { otherLabel: 'سایر' })

  assert.deepEqual(sections.map((section) => section.name), ['سرد', 'گرم'])
  assert.deepEqual(
    sections[1].products.map((product) => product.title),
    ['اسپرسو', 'لاته'],
  )
})

test('variations: price and availability follow the selected key', () => {
  const product = {
    price: 100000,
    trackInventory: false,
    variations: [
      { key: 'small', label: 'کوچک', price: 90000, active: true },
      { key: 'large', label: 'بزرگ', price: 120000, active: true, trackInventory: true, inventory: 0 },
      { key: 'gone', label: 'حذف‌شده', price: 1, active: false },
    ],
  }
  assert.equal(basePrice(product, 'large'), 120000)
  assert.equal(basePrice(product, null), 100000)
  assert.equal(basePrice(product, 'gone'), null)
  assert.equal(availabilityFor(product, 'large'), 'sold_out')
  assert.equal(availabilityFor(product, 'small'), 'available')
})

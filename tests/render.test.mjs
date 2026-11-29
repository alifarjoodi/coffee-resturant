import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import { formatPrice } from '../src/runtime.js'
import { signOrderReceipt } from '../src/receipt.js'
import { cmsEnv, rawRequest, site, startMockCms, startTheme } from './helpers.mjs'

const rejectionOrder = {
  id: 'aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa',
  reference: 'ESH-1001',
  status: 'pending',
  currency: 'IRT',
  createdAt: '2026-11-20T10:00:00.000Z',
  buyer: { name: 'مهمان', phone: '09121234567' },
  items: [
    {
      productTitle: 'لاته',
      quantity: 2,
      unitPrice: 205000,
      total: 410000,
      modifiers: [{ groupLabel: 'نوع شیر', optionLabel: 'شیر جو', priceDelta: 25000 }],
    },
  ],
  subtotal: 410000,
  discountTotal: 0,
  shippingTotal: 0,
  taxTotal: 0,
  total: 410000,
  cafe: { serviceMode: 'dine_in', tableLabel: 'میز ۳', fulfillment: 'rejected', fulfillmentReason: 'شیر جو تمام شد' },
}

const paidOrder = {
  ...rejectionOrder,
  id: 'bbbbbbbb-0000-4000-8000-bbbbbbbbbbbb',
  reference: 'ESH-1002',
  status: 'pending',
  cafe: { serviceMode: 'takeaway', fulfillment: 'accepted' },
}

describe('rendering against a CMS', () => {
  let cms
  let theme

  before(async () => {
    const orders = new Map([
      [rejectionOrder.id, rejectionOrder],
      [paidOrder.id, paidOrder],
    ])
    cms = await startMockCms({ orders })
    theme = await startTheme(cmsEnv(cms))
  })

  after(async () => {
    await theme.close()
    await cms.close()
  })

  test('home renders the POS menu in category order with CMS prices', async () => {
    const response = await rawRequest(theme.origin, '/')
    assert.equal(response.status, 200)
    assert.match(response.headers['content-type'], /text\/html/)

    const html = response.body
    assert.ok(html.includes('منوی کافه'))
    assert.ok(html.includes('لاته'))
    assert.ok(html.includes(formatPrice(180000, 'IRT', 'fa')))
    assert.ok(html.includes('تمام شد'), 'sold-out item must be marked')

    const cold = html.indexOf('menu-section__title" id="menu-section-0">سرد')
    const hot = html.indexOf('menu-section__title" id="menu-section-1">گرم')
    assert.ok(cold > -1 && hot > -1 && cold < hot, 'categories follow menuOrder')

    const espresso = html.indexOf('اسپرسو')
    const latte = html.indexOf('>لاته<')
    assert.ok(espresso > -1 && latte > -1 && espresso < latte, 'items follow menuOrder, not creation order')
  })

  test('design tokens come from the site, unmodified', async () => {
    const { body } = await rawRequest(theme.origin, '/')
    assert.ok(body.includes('#123456'), 'primary token emitted')
    assert.ok(body.includes('#abcdef'), 'accent token emitted')
    assert.match(body, /<html lang="fa" dir="rtl">/)
  })

  test('/menu is a first-class route and the table token never reaches the HTML', async () => {
    const response = await rawRequest(theme.origin, '/menu?tableToken=abcdefgh12token')
    assert.equal(response.status, 200)
    assert.ok(response.body.includes('دارای افزودنی') || response.body.includes('لاته'))

    const cookie = String(response.headers['set-cookie'] ?? '')
    assert.match(cookie, /eshobe_table=abcdefgh12token/)
    assert.match(cookie, /HttpOnly/)
    assert.ok(!response.body.includes('abcdefgh12token'), 'the token must not be rendered')
    assert.ok(response.body.includes('"hasTableToken":true'))
  })

  test('cart estimate is priced server-side with signed add-ons', async () => {
    const response = await rawRequest(theme.origin, '/api/cart/estimate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lines: [
          {
            key: 'line-1',
            product: '22222222-2222-4222-8222-222222222222',
            quantity: 2,
            modifiers: [
              { groupId: 'grp-milk', optionIds: ['opt-oat'] },
              { groupId: 'grp-extra', optionIds: ['opt-shot'] },
            ],
          },
        ],
      }),
    })
    assert.equal(response.status, 200)
    const json = JSON.parse(response.body)
    assert.equal(json.ok, true)
    assert.equal(json.total, 2 * (180000 + 25000 + 30000))
    assert.equal(json.totalLabel, formatPrice(470000, 'IRT', 'fa'))
    assert.equal(json.lines[0].modifiers.length, 2)
  })

  test('estimate refuses a missing required group', async () => {
    const response = await rawRequest(theme.origin, '/api/cart/estimate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lines: [{ key: 'line-1', product: '22222222-2222-4222-8222-222222222222', quantity: 1, modifiers: [] }],
      }),
    })
    assert.equal(response.status, 400)
    assert.equal(JSON.parse(response.body).ok, false)
  })

  test('estimate refuses a sold-out item', async () => {
    const response = await rawRequest(theme.origin, '/api/cart/estimate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lines: [{ key: 'line-1', product: '33333333-3333-4333-8333-333333333333', quantity: 1 }],
      }),
    })
    assert.equal(response.status, 409)
    const json = JSON.parse(response.body)
    assert.equal(json.code, 'sold_out')
  })

  test('receipt verifies the signature and renders both axes', async () => {
    const receipt = signOrderReceipt({ orderId: rejectionOrder.id, siteId: site.id, secret: 'test-secret' })
    const response = await rawRequest(theme.origin, `/checkout/${rejectionOrder.id}?r=${encodeURIComponent(receipt)}`)
    assert.equal(response.status, 200)
    assert.equal(response.headers['cache-control'], 'no-store')
    assert.equal(response.headers['referrer-policy'], 'no-referrer')

    assert.ok(response.body.includes('ESH-1001'))
    assert.ok(response.body.includes('پذیرفته نشد'), 'fulfilment axis is rendered')
    assert.ok(response.body.includes('شیر جو تمام شد'), 'the rejection reason is printed')
    // A rejected order must not invite a card transfer.
    assert.ok(!response.body.includes('کارت ۱۲۳۴'))
    assert.ok(!response.body.includes('abcdefgh12token'))
  })

  test('an accepted unpaid order shows the payment instructions', async () => {
    const receipt = signOrderReceipt({ orderId: paidOrder.id, siteId: site.id, secret: 'test-secret' })
    const response = await rawRequest(theme.origin, `/checkout/${paidOrder.id}?r=${encodeURIComponent(receipt)}`)
    assert.equal(response.status, 200)
    assert.ok(response.body.includes('کارت ۱۲۳۴'))
    assert.ok(response.body.includes('بیرون‌بر'))
  })

  test('a forged receipt is a 404, not an oracle', async () => {
    const response = await rawRequest(theme.origin, `/checkout/${rejectionOrder.id}?r=forgedsignaturevalue`)
    assert.equal(response.status, 404)
    assert.ok(!response.body.includes('ESH-1001'))
  })

  test('health answers without depending on the CMS', async () => {
    const response = await rawRequest(theme.origin, '/api/health')
    assert.equal(response.status, 200)
    const json = JSON.parse(response.body)
    assert.equal(json.ok, true)
    assert.equal(json.mode, 'cms')
    assert.equal(json.contractVersion, 1)
    assert.ok(!JSON.stringify(json).includes('eshobe_live_test'), 'the key is never published')
  })

  test('robots and sitemap are site-scoped', async () => {
    const robots = await rawRequest(theme.origin, '/robots.txt')
    assert.match(robots.body, /Sitemap: https:\/\/cafe\.test\/sitemap\.xml/)

    const sitemap = await rawRequest(theme.origin, '/sitemap.xml')
    assert.match(sitemap.body, /<loc>https:\/\/cafe\.test\/<\/loc>/)
  })

  test('locale handling: default prefix redirects, unserved locale is a 404', async () => {
    const redirect = await rawRequest(theme.origin, '/fa/menu?x=1', { headers: { accept: 'text/html' } })
    assert.equal(redirect.status, 308)
    assert.equal(redirect.headers.location, '/menu?x=1')

    const missing = await rawRequest(theme.origin, '/de/menu')
    assert.equal(missing.status, 404)
  })

  test('unknown pages are 404', async () => {
    const response = await rawRequest(theme.origin, '/does-not-exist')
    assert.equal(response.status, 404)
  })
})

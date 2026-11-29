/**
 * Demo mode is what a preview without credentials runs. It must exercise the same
 * rendering, cart and receipt path, and must never claim to have reached a CMS.
 */
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import { rawRequest, startTheme } from './helpers.mjs'

describe('preview (DEMO_MODE)', () => {
  let theme

  before(async () => {
    theme = await startTheme({ DEMO_MODE: 'true' })
  })

  after(async () => {
    await theme.close()
  })

  test('the sample café renders with the preview banner', async () => {
    const response = await rawRequest(theme.origin, '/')
    assert.equal(response.status, 200)
    assert.match(response.body, /حالت پیش‌نمایش/)
    assert.ok(response.body.includes('اسپرسو سینگل'))
    assert.ok(response.body.includes('تمام شد'))
  })

  test('/api/health reports demo mode', async () => {
    const response = await rawRequest(theme.origin, '/api/health')
    const json = JSON.parse(response.body)
    assert.equal(json.mode, 'demo')
    assert.equal(json.demo, true)
  })

  test('a demo order produces a signed receipt that says it was not registered', async () => {
    const created = await rawRequest(theme.origin, '/api/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'eshobe_table=table-token-1234' },
      body: JSON.stringify({
        items: [
          {
            product: 'demo-latte',
            quantity: 1,
            modifiers: [
              { groupId: 'grp-milk', optionIds: ['opt-whole'] },
              { groupId: 'grp-flavor', optionIds: ['opt-vanilla'] },
            ],
          },
        ],
        name: 'مهمان',
        phone: '09121234567',
        serviceMode: 'dine_in',
        paymentChoice: 'counter',
        checkoutRequestId: 'demo-request-1',
      }),
    })

    assert.equal(created.status, 200)
    const json = JSON.parse(created.body)
    assert.equal(json.ok, true)
    assert.match(json.confirmationUrl, /^\/checkout\/.+[?]r=/)

    const receipt = await rawRequest(theme.origin, json.confirmationUrl)
    assert.equal(receipt.status, 200)
    assert.ok(receipt.body.includes('این سفارش فقط در همین پیش‌نمایش ثبت شد'))
    assert.ok(receipt.body.includes('صرف در کافه'))
    assert.ok(!receipt.body.includes('table-token-1234'))
  })

  test('demo checkout refuses a cart the CMS would refuse', async () => {
    const missingGroup = await rawRequest(theme.origin, '/api/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ product: 'demo-latte', quantity: 1, modifiers: [] }],
        name: 'مهمان',
        phone: '09121234567',
        serviceMode: 'takeaway',
        checkoutRequestId: 'demo-request-2',
      }),
    })
    assert.equal(missingGroup.status, 400)

    const soldOut = await rawRequest(theme.origin, '/api/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [{ product: 'demo-cold-brew', quantity: 1 }],
        name: 'مهمان',
        phone: '09121234567',
        serviceMode: 'takeaway',
        checkoutRequestId: 'demo-request-3',
      }),
    })
    assert.equal(soldOut.status, 409)
  })

  test('CMS-owned API paths are not faked in demo mode', async () => {
    const response = await rawRequest(theme.origin, '/api/products')
    assert.equal(response.status, 503)
    assert.equal(JSON.parse(response.body).ok, false)
  })
})

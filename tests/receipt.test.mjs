import assert from 'node:assert/strict'
import { test } from 'node:test'

import { signOrderReceipt, signOrderReceipt as sign, verifyOrderReceipt } from '../src/receipt.js'

const orderId = 'ab12cd34-0000-4000-8000-abcdefabcdef'
const siteId = '11111111-1111-4111-8111-111111111111'

test('receipt signature: 22 base64url characters, verifies, and rejects tampering', () => {
  const secret = 'test-secret'
  const receipt = sign({ orderId, siteId, secret })
  assert.equal(receipt.length, 22)
  assert.match(receipt, /^[A-Za-z0-9_-]+$/)
  assert.equal(verifyOrderReceipt({ orderId, siteId, secret, receipt }), true)
  assert.equal(verifyOrderReceipt({ orderId, siteId, secret, receipt: `${receipt}x` }), false)
  assert.equal(verifyOrderReceipt({ orderId, siteId: 'another-site', secret, receipt }), false)
  assert.equal(verifyOrderReceipt({ orderId: 'other-order', siteId, secret, receipt }), false)
  assert.equal(verifyOrderReceipt({ orderId, siteId, secret: 'wrong', receipt }), false)
  assert.equal(verifyOrderReceipt({ orderId, siteId, secret, receipt: '' }), false)
})

test('receipt signature: signing without a secret refuses loudly', () => {
  assert.throws(() => signOrderReceipt({ orderId, siteId, secret: '' }))
})

/**
 * Receipt signatures — the same HMAC the CMS signs with (`src/lib/order-receipt.ts`).
 *
 * `HMAC-SHA256(PAYLOAD_SECRET, "eshobe-order-receipt:v1:<siteId>:<orderId>")`,
 * base64url, truncated to 22 characters (128 bits). The theme holds the site's copy of
 * `PAYLOAD_SECRET` as `ESHOBE_RECEIPT_SECRET`; without it a buyer can place an order
 * but cannot be shown its private details, and the theme refuses loudly instead of
 * half-working (theme-cafe-menu.md §5).
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const RECEIPT_LENGTH = 22

const digest = ({ orderId, siteId, secret }) =>
  createHmac('sha256', secret)
    .update(`eshobe-order-receipt:v1:${siteId}:${orderId}`)
    .digest('base64url')
    .slice(0, RECEIPT_LENGTH)

export const signOrderReceipt = ({ orderId, siteId, secret }) => {
  if (!secret) throw new Error('ESHOBE_RECEIPT_SECRET is not set')
  return digest({ orderId, siteId, secret })
}

export const verifyOrderReceipt = ({ orderId, receipt, siteId, secret }) => {
  if (!secret || typeof receipt !== 'string' || !receipt) return false
  const expected = Buffer.from(digest({ orderId, siteId, secret }), 'utf8')
  const given = Buffer.from(receipt.slice(0, 64), 'utf8')
  return expected.length === given.length && timingSafeEqual(expected, given)
}

/** Receipt URLs are site-relative and signed; the CMS returns exactly this shape. */
export const signedReceiptPath = ({ orderId, siteId, secret }) =>
  `/checkout/${orderId}?r=${encodeURIComponent(signOrderReceipt({ orderId, siteId, secret }))}`

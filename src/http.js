/** Small HTTP helpers shared by the router, the proxy and the receipt page. */
import { createHash } from 'node:crypto'

export const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

export const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

export const jsonScript = (value) =>
  JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026')

export const hash = (value) => createHash('sha256').update(value).digest('hex').slice(0, 10)

export const send = (res, status, body, headers = {}) => {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body ?? '', 'utf8')
  res.writeHead(status, {
    'content-length': String(payload.length),
    ...headers,
  })
  res.end(payload)
}

export const sendHtml = (res, status, html, headers = {}) =>
  send(res, status, html, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    ...headers,
  })

export const sendJson = (res, status, value, headers = {}) =>
  send(res, status, JSON.stringify(value), {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  })

export const redirect = (res, location, status = 308) => {
  res.writeHead(status, { location, 'content-length': '0', 'cache-control': 'no-store' })
  res.end()
}

const BODY_LIMIT = 1024 * 1024

/** Read a request body as bytes, refusing anything larger than 1 MiB. */
export const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        reject(Object.assign(new Error('request body too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })

/** Filter an incoming header object down to what may be forwarded upstream. */
export const forwardableHeaders = (headers) => {
  const result = {}
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue
    const name = key.toLowerCase()
    if (HOP_BY_HOP.has(name)) continue
    if (name === 'authorization' || name === 'cookie') continue // never forward visitor credentials upstream
    result[name] = Array.isArray(value) ? value.join(', ') : String(value)
  }
  return result
}

/**
 * CMS API passthrough for a proxied deployment (`proxiesApi: true`).
 *
 * Why `node:http` and not `fetch`: `Host` is a forbidden request header in the Fetch
 * standard, so `fetch(cmsUrl, { headers: { Host } })` silently sends the CMS's own
 * origin instead of the customer's domain. The CMS resolves the tenant from `Host`,
 * which turns every visitor write into `400 unknown host` while the page still looks
 * perfect (theme-cafe-menu.md §3.1).
 *
 * Reads on the HTML side keep using the site API key; nothing here attaches that key,
 * a visitor cookie or an `Authorization` header to upstream traffic.
 */
import http from 'node:http'
import https from 'node:https'
import { HOP_BY_HOP, forwardableHeaders, sendJson } from './http.js'

const responseHeaders = (headers) => {
  const result = {}
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue
    const name = key.toLowerCase()
    if (HOP_BY_HOP.has(name)) continue
    result[name] = Array.isArray(value) ? value.join(', ') : String(value)
  }
  return result
}

/**
 * Forward one request to the CMS, preserving the visitor's `Host`.
 * @returns {Promise<boolean>} whether a response was written
 */
export const proxyToCms = ({ req, res, config, body = null, timeoutMs = 15000 }) =>
  new Promise((resolve) => {
    let target
    try {
      target = new URL(req.url, config.cmsUrl)
      if (!target.pathname.startsWith('/api/')) throw new Error('only /api/* is proxied')
    } catch {
      sendJson(res, 404, { ok: false, message: 'Not found' })
      resolve(true)
      return
    }

    const transport = target.protocol === 'https:' ? https : http
    const headers = forwardableHeaders(req.headers)
    // The tenant is the customer's Host, not the CMS's and not the container's.
    headers.host = req.headers.host || target.host
    if (body && body.length) headers['content-length'] = String(body.length)
    else if (body) headers['content-length'] = '0'

    const request = transport.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: `${target.pathname}${target.search}`,
        method: req.method,
        headers,
        timeout: timeoutMs,
      },
      (response) => {
        res.writeHead(response.statusCode ?? 502, responseHeaders(response.headers))
        response.pipe(res)
        response.on('end', () => resolve(true))
        response.on('error', () => resolve(true))
      },
    )

    request.on('timeout', () => request.destroy(new Error('CMS proxy timeout')))
    request.on('error', (error) => {
      if (res.headersSent) {
        res.end()
        resolve(true)
        return
      }
      console.warn(JSON.stringify({ event: 'api_proxy_failed', path: req.url, message: error.message }))
      sendJson(res, 502, { ok: false, message: 'ارتباط با CMS برقرار نشد. دوباره تلاش کنید.' })
      resolve(true)
    })

    if (body && body.length) request.write(body)
    request.end()
  })

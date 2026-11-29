/**
 * Coffee Restaurant — an Eshobe CMS theme (contractVersion 1).
 *
 * A plain Node 22 HTTP server: server-rendered pages from the CMS, a browser draft
 * basket, and a passthrough for the CMS-owned `/api/*` paths a proxied deployment
 * needs. No framework, no client-side price authority, no tenant in a query param.
 *
 * Start with `npm start`. Without credentials it renders the setup checklist;
 * `DEMO_MODE=true` renders the sample café through the same code path.
 */
import http from 'node:http'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

import { loadConfig, missingConfig } from './src/config.js'
import { CmsClient, CmsError } from './src/cms.js'
import { DemoClient } from './src/demo.js'
import { priceCart, estimatePayload, normalizeCheckoutBody } from './src/cart.js'
import { proxyToCms } from './src/proxy.js'
import { hash, readBody, redirect, send, sendHtml, sendJson } from './src/http.js'
import { localeStrings } from './src/i18n.js'
import { localeHref, pagePath, postPath, toAsciiDigits } from './src/runtime.js'
import {
  renderCmsPage,
  renderHome,
  renderMenuRoute,
  renderPost,
  renderPosts,
  renderProductPage,
  renderReceiptPage,
  renderSearch,
} from './src/pages.js'
import { errorPage, holdingPage, notFoundPage, setupPage } from './src/views/errors.js'
import { signOrderReceipt } from './src/receipt.js'

const LOCALE_SEGMENT = /^[a-z]{2}(-[A-Za-z]{2})?$/
const TABLE_TOKEN = /^[A-Za-z0-9._~:/+-]{8,512}$/
const TABLE_COOKIE = 'eshobe_table'

const decodePath = (value) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const parseCookies = (header = '') =>
  Object.fromEntries(
    String(header)
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf('=')
        if (index < 0) return [part, '']
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))]
      }),
  )

const requestOrigin = (req, config) => {
  if (config.publicOrigin) return config.publicOrigin
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? 'https' : 'http'
  return `${proto}://${req.headers.host ?? 'localhost'}`
}

const normalizePath = (value) => {
  const path = decodePath(value).replace(/\/+$/, '')
  return path === '' ? '/' : path
}

const phone = (value) => {
  const ascii = toAsciiDigits(String(value ?? '')).replace(/[^\d+]/g, '')
  return /^0?9\d{9}$/.test(ascii) ? ascii : null
}

const loadAssets = async () => {
  const [css, js] = await Promise.all([
    readFile(new URL('./public/app.css', import.meta.url)),
    readFile(new URL('./public/app.js', import.meta.url)),
  ])
  return {
    css: { body: css, version: hash(css) },
    js: { body: js, version: hash(js) },
  }
}

export const createApp = async (config) => {
  const assets = await loadAssets()
  // The browser cart needs the same digit mapping as the server. Serve the vendored
  // runtime module instead of re-implementing `toLocaleDigits` in the bundle.
  const fonts = new Map()
  for (const file of [
    'vazirmatn-arabic-400-normal.woff2',
    'vazirmatn-arabic-700-normal.woff2',
    'vazirmatn-latin-400-normal.woff2',
    'vazirmatn-latin-700-normal.woff2',
  ]) {
    fonts.set(file, await readFile(new URL(`./public/fonts/${file}`, import.meta.url)))
  }

  const vendorModules = new Map()
  for (const name of ['digits', 'format', 'money', 'theme', 'locale', 'slug', 'blocks', 'index']) {
    vendorModules.set(
      name,
      await readFile(new URL(`./vendor/eshobe-site-runtime/dist/${name}.js`, import.meta.url)),
    )
  }
  const demo = config.mode === 'demo'
  const client = demo
    ? new DemoClient(config, `http://127.0.0.1:${config.port}`)
    : config.mode === 'cms'
      ? new CmsClient(config)
      : null

  if (demo && !config.receiptSecret) {
    // A preview receipt is signed locally so the flow is visible; it never leaves this process.
    config.receiptSecret = 'demo-receipt-secret'
  }

  const siteCache = { value: null, at: 0 }
  const getSite = async () => {
    if (!client) return null
    const now = Date.now()
    if (siteCache.value && now - siteCache.at < 5000) return siteCache.value
    const site = await client.getSite()
    siteCache.value = site
    siteCache.at = now
    return site
  }

  const resolveLocale = (site, segments) => {
    const first = segments[0]
    if (first && LOCALE_SEGMENT.test(first)) {
      if (!site.availableLocales.includes(first)) return { unsupported: true }
      return { locale: first, segments: segments.slice(1), redirectToDefaultPrefix: first === site.defaultLocale }
    }
    return { locale: site.defaultLocale, segments }
  }

  const findRedirect = async ({ client, ctx }) => {
    try {
      const rows = await client.getRedirects({ locale: ctx.locale })
      const wanted = normalizePath(ctx.restPath)
      const row = rows.find((candidate) => normalizePath(String(candidate.from ?? '')) === wanted)
      if (!row) return null
      const target = row.to ?? {}
      if (target.type === 'custom' && typeof target.url === 'string') {
        return /^https?:\/\//i.test(target.url) ? target.url : localeHref(target.url, ctx.locale, ctx.site.defaultLocale)
      }
      const doc = target.reference?.value
      if (doc && typeof doc === 'object' && doc.slug) {
        switch (target.reference.relationTo) {
          case 'pages':
            return localeHref(pagePath(doc.slug), ctx.locale, ctx.site.defaultLocale)
          case 'posts':
            return localeHref(postPath(doc.slug), ctx.locale, ctx.site.defaultLocale)
          default:
            return null
        }
      }
      return null
    } catch {
      return null
    }
  }

  const contextFor = async ({ req, url, site, locale, segments, tableToken }) => {
    const t = localeStrings(locale)
    const restPath = `/${segments.join('/')}`.replace(/\/+$/, '') || '/'
    const nav = await client.getNavigation({ locale }).catch(() => ({ header: [], footer: [] }))
    return {
      site,
      locale,
      currency: site.store.currency,
      t,
      nav,
      config,
      demo,
      tableToken,
      segments,
      restPath,
      unescapedPath: restPath,
      path: localeHref(restPath, locale, site.defaultLocale),
      origin: requestOrigin(req, config),
      assets: { css: assets.css.version, js: assets.js.version },
      cafe: false,
      menuTitle: site.themeRuntime?.settings?.menuTitle || t.menuTitle,
      menuViews: [],
    }
  }

  const renderRoute = async ({ req, url, site, locale, segments, tableToken }) => {
    const ctx = await contextFor({ req, url, site, locale, segments, tableToken })

    if (site.status !== 'active') return { status: 200, html: holdingPage({ site, locale, t: ctx.t }).html }

    const wanted = await findRedirect({ client, ctx })
    if (wanted) {
      const query = url.search && !wanted.includes('?') ? url.search : ''
      return { redirect: `${wanted}${query}` }
    }

    const [first, ...rest] = segments

    if (!first) return renderHome({ ctx, client })
    if (first === 'menu' && rest.length === 0) return renderMenuRoute({ ctx, client })
    if (first === 'products' && rest.length === 1) {
      const page = await renderProductPage({ ctx, client, slug: rest[0] })
      return page ?? notFoundPage({ site, locale, demo, t: ctx.t })
    }
    if (first === 'products') return notFoundPage({ site, locale, demo, t: ctx.t })
    if (first === 'posts' && rest.length === 0) return renderPosts({ ctx, client })
    if (first === 'posts' && rest.length === 1) {
      const page = await renderPost({ ctx, client, slug: rest[0] })
      return page ?? notFoundPage({ site, locale, demo, t: ctx.t })
    }
    if (first === 'search' && rest.length === 0) return renderSearch({ ctx, client, term: url.searchParams.get('q') })
    if (first === 'checkout' && rest.length === 1) {
      return renderReceiptPage({
        ctx,
        client,
        orderId: rest[0],
        receipt: url.searchParams.get('r'),
        config,
      })
    }

    if (rest.length === 0) {
      const page = await renderCmsPage({ ctx, client, slug: first })
      return page ?? notFoundPage({ site, locale, demo, t: ctx.t })
    }

    return notFoundPage({ site, locale, demo, t: ctx.t })
  }

  const robots = ({ origin, active }) =>
    active
      ? `User-agent: *\nAllow: /\nDisallow: /checkout/\nDisallow: /search\nSitemap: ${origin}/sitemap.xml\n`
      : 'User-agent: *\nDisallow: /\n'

  const sitemap = async ({ site, locale, origin }) => {
    const [pages, posts] = await Promise.all([
      client.listPageSlugs({ locale }).catch(() => []),
      client.listPostSlugs({ locale }).catch(() => []),
    ])
    const urls = [
      ...pages.map((page) => localeHref(pagePath(page.slug), locale, site.defaultLocale)),
      ...posts.map((post) => (post.slug ? localeHref(postPath(post.slug), locale, site.defaultLocale) : null)),
    ]
      .filter(Boolean)
      .map((path) => `<url><loc>${new URL(path, origin).toString().replaceAll('&', '&amp;')}</loc></url>`)
      .join('')
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`
  }

  const demoCheckout = async ({ body, site, locale, tableToken }) => {
    const ctx = {
      site,
      locale,
      t: localeStrings(locale),
      demo: true,
    }
    const priced = await priceCart({ client, ctx, lines: body.items })
    if (!priced.ok) return { status: priced.status, json: { ok: false, message: priced.message } }

    const name = String(body.name ?? '').trim()
    const buyerPhone = phone(body.phone)
    if (!name || !buyerPhone) return { status: 400, json: { ok: false, message: 'نام و شمارهٔ موبایل را وارد کنید.' } }

    if (body.serviceMode !== undefined && body.serviceMode !== 'dine_in' && body.serviceMode !== 'takeaway') {
      return { status: 400, json: { ok: false, message: 'این نوع سرویس در دسترس نیست؛ فقط سفارش حضوری یا بیرون‌بر ممکن است.' } }
    }
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(String(body.checkoutRequestId ?? ''))) {
      return { status: 400, json: { ok: false, message: 'این سفارش پذیرفته نشد؛ صفحه را دوباره باز کنید.' } }
    }
    const serviceMode = body.serviceMode === 'dine_in' ? 'dine_in' : 'takeaway'
    if (serviceMode === 'dine_in' && !tableToken) {
      return { status: 400, json: { ok: false, message: 'نشان میز معتبر نیست؛ QR روی میز را دوباره اسکن کنید.' } }
    }

    const id = `demo-${Date.now().toString(36)}`
    const order = {
      id,
      reference: `DEMO-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      status: 'pending',
      currency: priced.currency,
      createdAt: new Date().toISOString(),
      buyer: { name, phone: buyerPhone, note: String(body.note ?? '').slice(0, 500) || undefined },
      items: priced.lines.map((line) => ({
        productTitle: line.title,
        variationLabel: line.variation || undefined,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        total: line.total,
        modifiers: line.modifiers,
      })),
      subtotal: priced.subtotal,
      discountTotal: 0,
      shippingTotal: 0,
      taxTotal: 0,
      total: priced.total,
      cafe: { serviceMode, fulfillment: 'awaiting_approval' },
    }
    client.createOrder(order)

    const confirmationUrl = `/checkout/${id}?r=${encodeURIComponent(
      signOrderReceipt({ orderId: id, siteId: String(site.id), secret: config.receiptSecret }),
    )}`

    return { status: 200, json: { ok: true, orderId: id, reference: order.reference, confirmationUrl, redirectUrl: null } }
  }

  const handler = async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`)
    const pathname = normalizePath(url.pathname)
    const method = req.method ?? 'GET'

    // Theme-owned routes first: they never reach the CMS.
    if (pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        mode: config.mode,
        contractVersion: 1,
        siteId: config.siteId ?? null,
        demo,
        uptimeSeconds: Math.round(process.uptime()),
      })
      return
    }

    if (pathname === '/api/revalidate') {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, message: 'Method not allowed' })
        return
      }
      if (!config.revalidateSecret) {
        sendJson(res, 503, { ok: false, message: 'ESHOBE_REVALIDATE_SECRET is not set.' })
        return
      }
      const raw = await readBody(req).catch(() => Buffer.alloc(0))
      const signature = String(req.headers['x-eshobe-signature'] ?? '')
      const expected = `sha256=${createHmac('sha256', config.revalidateSecret).update(raw).digest('hex')}`
      const a = Buffer.from(signature)
      const b = Buffer.from(expected)
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        sendJson(res, 401, { ok: false, message: 'Invalid signature' })
        return
      }
      const purged = client?.invalidate?.('') ?? 0
      siteCache.value = null
      sendJson(res, 200, { revalidated: true, purged })
      return
    }

    if (pathname === '/api/cart/estimate') {
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, message: 'Method not allowed' })
        return
      }
      if (!client) {
        sendJson(res, 503, { ok: false, message: 'CMS is not connected.' })
        return
      }
      let body
      try {
        body = JSON.parse((await readBody(req)).toString('utf8'))
      } catch {
        sendJson(res, 400, { ok: false, message: 'Invalid JSON body' })
        return
      }
      try {
        const site = await getSite()
        const locale =
          typeof body?.locale === 'string' && site.availableLocales.includes(body.locale)
            ? body.locale
            : site.defaultLocale
        const ctx = { site, locale, t: localeStrings(locale), demo }
        const priced = await priceCart({ client, ctx, lines: body?.lines })
        if (!priced.ok) {
          sendJson(res, priced.status, { ok: false, message: priced.message, code: priced.code })
          return
        }
        sendJson(res, 200, estimatePayload(priced))
      } catch (error) {
        sendJson(res, error.status ?? 503, { ok: false, message: error.message })
      }
      return
    }

    if (pathname.startsWith('/api/')) {
      if (!client) {
        sendJson(res, 503, { ok: false, message: 'CMS is not connected.' })
        return
      }

      if (demo) {
        if (pathname === '/api/checkout' && method === 'POST') {
          let body
          try {
            body = JSON.parse((await readBody(req)).toString('utf8'))
          } catch {
            sendJson(res, 400, { ok: false, message: 'Invalid JSON body' })
            return
          }
          try {
            const site = await getSite()
            const cookies = parseCookies(req.headers.cookie)
            const result = await demoCheckout({
              body,
              site,
              locale: site.defaultLocale,
              tableToken: TABLE_TOKEN.test(cookies[TABLE_COOKIE] ?? '') ? cookies[TABLE_COOKIE] : null,
            })
            sendJson(res, result.status, result.json)
          } catch (error) {
            sendJson(res, error.status ?? 503, { ok: false, message: error.message })
          }
          return
        }
        sendJson(res, 503, {
          ok: false,
          message: 'این پیش‌نمایش به CMS متصل نیست و فقط سفارش آزمایشی می‌پذیرد.',
        })
        return
      }

      const rawBody = method === 'GET' || method === 'HEAD' ? null : await readBody(req).catch(() => null)
      let body = rawBody
      if (pathname === '/api/checkout' && rawBody) {
        const cookies = parseCookies(req.headers.cookie)
        const token = TABLE_TOKEN.test(cookies[TABLE_COOKIE] ?? '') ? cookies[TABLE_COOKIE] : null
        body = normalizeCheckoutBody({ rawBody, tableToken: token }).body
      }
      await proxyToCms({ req, res, config, body })
      return
    }

    const fontMatch = pathname.match(/^\/fonts\/(vazirmatn-(?:arabic|latin)-(?:400|700)-normal\.woff2)$/)
    if (fontMatch && fonts.has(fontMatch[1])) {
      send(res, 200, fonts.get(fontMatch[1]), {
        'content-type': 'font/woff2',
        'cache-control': 'public, max-age=31536000, immutable',
      })
      return
    }

    const vendorMatch = pathname.match(/^\/vendor\/eshobe-site-runtime\/dist\/([a-z]+)\.js$/)
    if (vendorMatch && vendorModules.has(vendorMatch[1])) {
      send(res, 200, vendorModules.get(vendorMatch[1]), {
        'content-type': 'text/javascript; charset=utf-8',
        'cache-control': 'public, max-age=600',
      })
      return
    }

    // Static assets (versioned).
    if (pathname === '/app.css' || pathname === '/app.js') {
      const asset = pathname === '/app.css' ? assets.css : assets.js
      send(res, 200, asset.body, {
        'content-type': pathname === '/app.css' ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
        'cache-control': 'public, max-age=31536000, immutable',
      })
      return
    }

    if (config.mode === 'setup') {
      const page = setupPage({ locale: 'fa', missing: missingConfig(config) })
      sendHtml(res, page.status, page.html)
      return
    }

    let site
    try {
      site = await getSite()
    } catch (error) {
      const page = errorPage({ site: null, locale: 'fa', demo, message: error.message })
      sendHtml(res, 503, page.html)
      return
    }

    if (pathname === '/robots.txt') {
      const origin = requestOrigin(req, config)
      send(res, 200, robots({ origin, active: site.status === 'active' }), {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'public, max-age=300',
      })
      return
    }

    if (pathname === '/sitemap.xml') {
      const origin = requestOrigin(req, config)
      const segments = []
      const resolved = resolveLocale(site, segments)
      const xml = await sitemap({ site, locale: resolved.locale ?? site.defaultLocale, origin })
      send(res, 200, xml, {
        'content-type': 'application/xml; charset=utf-8',
        'cache-control': 'public, max-age=300',
      })
      return
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { ok: false, message: 'Method not allowed' })
      return
    }

    const segments = pathname.split('/').filter(Boolean)
    const resolved = resolveLocale(site, segments)

    if (resolved.unsupported) {
      const page = notFoundPage({ site, locale: site.defaultLocale, demo })
      sendHtml(res, 404, page.html)
      return
    }

    if (resolved.redirectToDefaultPrefix) {
      const rest = resolved.segments.join('/')
      redirect(res, `/${rest}${url.search}`, 308)
      return
    }

    const cookies = parseCookies(req.headers.cookie)
    const queryToken = url.searchParams.get('tableToken') ?? url.searchParams.get('t')
    const tableToken =
      queryToken && TABLE_TOKEN.test(queryToken)
        ? queryToken
        : TABLE_TOKEN.test(cookies[TABLE_COOKIE] ?? '')
          ? cookies[TABLE_COOKIE]
          : null

    let result
    try {
      result = await renderRoute({
        req,
        url,
        site,
        locale: resolved.locale,
        segments: resolved.segments,
        tableToken,
      })
    } catch (error) {
      if (error instanceof CmsError && error.status === 404) {
        const page = notFoundPage({ site, locale: resolved.locale, demo })
        sendHtml(res, 404, page.html)
        return
      }
      console.error(JSON.stringify({ event: 'render_failed', path: pathname, message: error.message }))
      const page = errorPage({ site, locale: resolved.locale, demo, message: error.message })
      sendHtml(res, 503, page.html)
      return
    }

    if (result?.redirect) {
      redirect(res, result.redirect, 308)
      return
    }

    const headers = { ...(result.headers ?? {}) }
    if (queryToken && TABLE_TOKEN.test(queryToken)) {
      headers['set-cookie'] = `${TABLE_COOKIE}=${encodeURIComponent(queryToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200${
        requestOrigin(req, config).startsWith('https') ? '; Secure' : ''
      }`
    }

    sendHtml(res, result.status ?? 200, result.html, headers)
  }

  return { handler, client, assets, config }
}

export const start = async (config = loadConfig()) => {
  const app = await createApp(config)
  const server = http.createServer((req, res) => {
    app.handler(req, res).catch((error) => {
      console.error(JSON.stringify({ event: 'unhandled', message: error.message }))
      if (!res.headersSent) sendJson(res, 500, { ok: false, message: 'Internal error' })
      else res.end()
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(config.port, config.host, resolve)
  })
  console.log(
    JSON.stringify({
      event: 'listening',
      url: `http://${config.host}:${config.port}`,
      mode: config.mode,
      cms: config.cmsUrl ? 'configured' : 'missing',
    }),
  )
  return { server, app }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}

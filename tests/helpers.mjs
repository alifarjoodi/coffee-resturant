/**
 * Test fixtures: a minimal CMS that speaks the documented shapes, and the theme app
 * started against it on an ephemeral port.
 */
import http from 'node:http'

import { createApp } from '../server.js'
import { loadConfig } from '../src/config.js'

export const site = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'کافه آزمون',
  slug: 'test-cafe',
  domain: 'cafe.test',
  type: 'store',
  status: 'active',
  contractVersion: 1,
  availableLocales: ['fa', 'en'],
  defaultLocale: 'fa',
  blocks: ['content', 'productGrid', 'cta', 'faq', 'contact'],
  branding: { displayName: 'کافه آزمون', tagline: 'قهوهٔ تست', primaryLogo: null },
  media: { origin: 'https://cms.test', basePath: '/api/media/file' },
  menus: { items: [], locations: [] },
  store: { currency: 'IRT', paymentProvider: 'counter' },
  payments: { methods: [] },
  theme: { primary: '#123456', accent: '#abcdef', background: '#ffffff', foreground: '#111111', radius: 'lg', lineHeight: 2 },
  themeRuntime: { theme: { key: 'coffee-resturant' }, package: { key: 'coffee-resturant' }, settings: { menuTitle: 'منوی تست' }, bindings: {} },
}

export const categories = [
  { id: 'term-hot', name: 'گرم', description: 'نوشیدنی گرم', menuOrder: 20, menuSourceId: 'cat:hot', taxonomy: 'tax-1' },
  { id: 'term-cold', name: 'سرد', description: null, menuOrder: 10, menuSourceId: 'cat:cold', taxonomy: 'tax-1' },
]

const groups = [
  {
    sourceId: 'grp-milk',
    label: 'نوع شیر',
    minSelections: 1,
    maxSelections: 1,
    active: true,
    menuOrder: 0,
    options: [
      { sourceId: 'opt-whole', label: 'شیر کامل', priceDelta: 0, active: true, menuOrder: 0 },
      { sourceId: 'opt-oat', label: 'شیر جو', priceDelta: 25000, active: true, menuOrder: 1 },
    ],
  },
  {
    sourceId: 'grp-extra',
    label: 'افزودنی',
    minSelections: 0,
    maxSelections: 999,
    active: true,
    menuOrder: 1,
    options: [
      { sourceId: 'opt-shot', label: 'شات', priceDelta: 30000, active: true, menuOrder: 0 },
      { sourceId: 'opt-retired', label: 'بازنشسته', priceDelta: 99000, active: false, menuOrder: 1 },
    ],
  },
]

export const products = [
  {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'لاته',
    slug: 'latte',
    summary: 'شیر و اسپرسو',
    price: 180000,
    menuOrder: 2,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:latte',
    menuAvailability: 'available',
    trackInventory: true,
    inventory: 5,
    _status: 'published',
    createdAt: '2026-01-01T00:00:00.000Z',
    terms: [{ id: 'term-hot', name: 'گرم' }],
    modifierGroups: groups,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    title: 'آیس لاته',
    slug: 'iced-latte',
    summary: '',
    price: 200000,
    menuOrder: 1,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:iced-latte',
    menuAvailability: 'sold_out',
    trackInventory: false,
    inventory: null,
    _status: 'published',
    createdAt: '2026-02-01T00:00:00.000Z',
    terms: [{ id: 'term-cold', name: 'سرد' }],
    modifierGroups: [],
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    title: 'اسپرسو',
    slug: 'espresso',
    summary: '',
    price: 140000,
    menuOrder: 1,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:espresso',
    menuAvailability: 'available',
    trackInventory: true,
    inventory: 0,
    _status: 'published',
    createdAt: '2026-03-01T00:00:00.000Z',
    terms: [{ id: 'term-hot', name: 'گرم' }],
    modifierGroups: [],
  },
]

export const pages = [
  {
    id: '55555555-5555-4555-8555-555555555555',
    title: 'کافه آزمون',
    slug: 'home',
    _status: 'published',
    layout: [
      {
        id: 'block-menu',
        blockType: 'productGrid',
        mode: 'cafe',
        populateBy: 'collection',
        limit: 100,
        columns: '3',
        showBuyButton: true,
        heading: 'منوی کافه',
        intro: 'از منوی POS',
      },
    ],
    meta: { description: 'توضیح صفحه' },
  },
]

const matchWhere = (url, field) => {
  const values = []
  for (const [key, value] of url.searchParams) {
    if (key.endsWith(`[${field}][equals]`)) values.push(value)
  }
  return values
}

const json = (res, status, value) => {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

export const startMockCms = async ({ orders = new Map() } = {}) => {
  const requests = []
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://cms.test')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    requests.push({
      method: req.method,
      path: url.pathname,
      search: url.search,
      host: req.headers.host,
      authorization: req.headers.authorization ?? null,
      body: body.toString('utf8'),
    })

    if (url.pathname === '/api/site') return json(res, 200, site)

    if (url.pathname === '/api/products') {
      const ids = matchWhere(url, 'id')
      const cafe = [...url.searchParams.keys()].some((key) => key === 'where[and][1][menuSourceSystem][equals]')
      let rows = products.filter((product) => product._status === 'published')
      if (ids.length) rows = rows.filter((product) => ids.includes(product.id))
      if (cafe) rows = rows.filter((product) => product.menuSourceSystem === 'biza_miz')
      return json(res, 200, { docs: rows, totalDocs: rows.length })
    }

    if (url.pathname === '/api/taxonomy-definitions') {
      return json(res, 200, { docs: [{ id: 'tax-1', key: 'cafe_menu_category' }] })
    }

    if (url.pathname === '/api/taxonomy-terms') {
      return json(res, 200, { docs: categories })
    }

    if (url.pathname === '/api/pages') {
      const slugs = matchWhere(url, 'slug')
      const ids = matchWhere(url, 'id')
      const rows = pages.filter(
        (page) => (slugs.length ? slugs.includes(page.slug) : true) && (ids.length ? ids.includes(page.id) : true),
      )
      return json(res, 200, { docs: rows, totalDocs: rows.length })
    }

    if (url.pathname === '/api/header' || url.pathname === '/api/footer') {
      return json(res, 200, { navItems: [{ link: { type: 'custom', url: '/menu', label: 'منو' } }] })
    }

    if (url.pathname === '/api/redirects') return json(res, 200, { docs: [] })

    if (url.pathname === '/api/store') {
      return json(res, 200, { docs: [{ currency: 'IRT', paymentProvider: 'counter', paymentInstructions: 'کارت ۱۲۳۴' }] })
    }

    if (url.pathname.startsWith('/api/orders/')) {
      const id = url.pathname.split('/').pop()
      return orders.has(id) ? json(res, 200, orders.get(id)) : json(res, 404, { message: 'not found' })
    }

    if (url.pathname === '/api/checkout') {
      if (body.toString('utf8').includes('serviceMode')) {
        return json(res, 200, { ok: true, orderId: 'order-1', reference: 'ESH-1', confirmationUrl: '/checkout/order-1?r=sig' })
      }
      return json(res, 400, { ok: false, message: 'received' })
    }

    if (url.pathname === '/api/posts') return json(res, 200, { docs: [] })

    return json(res, 404, { message: 'unknown' })
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    server,
    origin: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

export const startTheme = async (env) => {
  const config = loadConfig({ ...env, PORT: '0' })
  const app = await createApp(config)
  const server = http.createServer((req, res) => {
    app.handler(req, res).catch((error) => {
      res.writeHead(500)
      res.end(error.stack)
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    origin: `http://127.0.0.1:${port}`,
    client: app.client,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

export const cmsEnv = (cms) => ({
  ESHOBE_CMS_URL: cms.origin,
  ESHOBE_API_KEY: 'eshobe_live_test',
  ESHOBE_SITE_ID: site.id,
  ESHOBE_SITE_DOMAIN: site.domain,
  ESHOBE_PUBLIC_ORIGIN: 'https://cafe.test',
  ESHOBE_RECEIPT_SECRET: 'test-secret',
  ESHOBE_REVALIDATE_SECRET: 'revalidate-secret',
  DEMO_MODE: 'false',
})

/** fetch() cannot set `Host`, so proxy tests need a raw request. */
export const rawRequest = (origin, path, { method = 'GET', headers = {}, body = null } = {}) =>
  new Promise((resolve, reject) => {
    const url = new URL(path, origin)
    const payload = body === null ? null : Buffer.from(body)
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        headers: {
          ...headers,
          ...(payload ? { 'content-length': String(payload.length) } : {}),
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
        )
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })

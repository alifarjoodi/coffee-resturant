/**
 * Preview data — `DEMO_MODE=true`, development and screenshots only.
 *
 * It implements the same read surface as `CmsClient`, so the real rendering path
 * (menu rules, add-on pricing, cart, receipt) runs exactly as it does against a CMS.
 * No fixture ever reaches a CMS, and an order placed here is stored in memory and
 * labelled as unregistered on its receipt.
 */

const DEMO_SITE = {
  id: 'demo-site',
  name: 'کافه رستوران',
  slug: 'demo',
  domain: 'demo.localhost',
  type: 'store',
  status: 'active',
  contractVersion: 1,
  availableLocales: ['fa', 'en'],
  defaultLocale: 'fa',
  blocks: ['content', 'mediaBlock', 'cta', 'features', 'testimonials', 'faq', 'contact', 'productGrid', 'gallery'],
  branding: {
    displayName: 'کافه رستوران',
    displayNameFa: 'کافه رستوران',
    tagline: 'قهوهٔ تازه، هر روز',
    primaryLogo: null,
    homeLogo: null,
  },
  media: { origin: 'http://localhost:3000', basePath: '/api/media/file' },
  menus: { items: [], locations: [] },
  store: { currency: 'IRT', paymentProvider: 'counter' },
  payments: { methods: [] },
  // CMS defaults, not a theme decision: the site's own tokens replace these.
  theme: { primary: '#0f766e', accent: '#f59e0b', background: '#ffffff', foreground: '#0a0a0a', radius: 'md', lineHeight: 1.8 },
  themeRuntime: { theme: { key: 'demo' }, package: { key: 'demo' }, settings: { menuTitle: 'منوی کافه' }, bindings: {} },
}

const group = (sourceId, label, minSelections, maxSelections, options) => ({
  sourceId,
  label,
  minSelections,
  maxSelections,
  active: true,
  menuOrder: 0,
  options: options.map(([id, optionLabel, priceDelta, active = true], index) => ({
    sourceId: id,
    label: optionLabel,
    priceDelta,
    active,
    menuOrder: index,
  })),
})

const PRODUCTS = [
  {
    id: 'demo-espresso',
    title: 'اسپرسو سینگل',
    summary: '۱۸ گرم دانهٔ تازه، طعم شکلات تلخ',
    slug: 'espresso',
    price: 140000,
    menuOrder: 1,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:espresso',
    menuAvailability: 'available',
    trackInventory: true,
    inventory: 14,
    categoryIds: ['cat-espresso'],
    modifierGroups: [
      group('grp-shot', 'افزودنی', 0, 999, [
        ['opt-double', 'شات دوم', 35000],
        ['opt-decaf', 'بدون کافئین', 0],
      ]),
    ],
  },
  {
    id: 'demo-americano',
    title: 'آمریکانو',
    summary: 'اسپرسو و آب گرم',
    slug: 'americano',
    price: 165000,
    menuOrder: 2,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:americano',
    menuAvailability: 'available',
    trackInventory: true,
    inventory: 9,
    categoryIds: ['cat-espresso'],
    modifierGroups: [],
  },
  {
    id: 'demo-latte',
    title: 'لاته',
    summary: 'اسپرسو و شیر بخارپز',
    slug: 'latte',
    price: 185000,
    menuOrder: 1,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:latte',
    menuAvailability: 'available',
    trackInventory: true,
    inventory: 20,
    categoryIds: ['cat-milk'],
    modifierGroups: [
      group('grp-milk', 'نوع شیر', 1, 1, [
        ['opt-whole', 'شیر کامل', 0],
        ['opt-oat', 'شیر جو دوسر', 25000],
        ['opt-soy', 'شیر سویا', 20000],
      ]),
      group('grp-flavor', 'طعم', 0, 2, [
        ['opt-vanilla', 'وانیل', 15000],
        ['opt-caramel', 'کارامل', 15000],
        ['opt-cinnamon', 'دارچین', 5000],
      ]),
    ],
  },
  {
    id: 'demo-cappuccino',
    title: 'کاپوچینو',
    summary: 'کف شیر مخملی',
    slug: 'cappuccino',
    price: 175000,
    menuOrder: 2,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:cappuccino',
    menuAvailability: 'available',
    trackInventory: true,
    inventory: 6,
    categoryIds: ['cat-milk'],
    modifierGroups: [
      group('grp-milk', 'نوع شیر', 1, 1, [
        ['opt-whole', 'شیر کامل', 0],
        ['opt-oat', 'شیر جو دوسر', 25000],
      ]),
    ],
  },
  {
    id: 'demo-cold-brew',
    title: 'کلد برو',
    summary: 'دم‌کردهٔ سرد ۱۸ ساعته',
    slug: 'cold-brew',
    price: 195000,
    menuOrder: 1,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:cold-brew',
    menuAvailability: 'sold_out',
    trackInventory: true,
    inventory: 0,
    categoryIds: ['cat-cold'],
    modifierGroups: [],
  },
  {
    id: 'demo-iced-latte',
    title: 'آیس لاته',
    summary: 'لاته با یخ',
    slug: 'iced-latte',
    price: 205000,
    menuOrder: 2,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:iced-latte',
    menuAvailability: 'available',
    trackInventory: true,
    inventory: 12,
    categoryIds: ['cat-cold'],
    modifierGroups: [
      group('grp-syrup', 'شربت', 0, 1, [
        ['opt-hazelnut', 'فندق', 20000],
        ['opt-vanilla', 'وانیل', 15000],
      ]),
    ],
  },
  {
    id: 'demo-cheesecake',
    title: 'چیزکیک نیویورکی',
    summary: 'با سس تمشک',
    slug: 'cheesecake',
    price: 230000,
    menuOrder: 1,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:cheesecake',
    menuAvailability: 'available',
    trackInventory: false,
    inventory: null,
    categoryIds: ['cat-dessert'],
    modifierGroups: [],
  },
  {
    id: 'demo-croissant',
    title: 'کروسان کره‌ای',
    summary: 'تازه از تنور',
    slug: 'croissant',
    price: 120000,
    menuOrder: 2,
    menuSourceSystem: 'biza_miz',
    menuSourceId: 'item:croissant',
    menuAvailability: 'available',
    trackInventory: false,
    inventory: null,
    categoryIds: ['cat-dessert'],
    modifierGroups: [],
  },
]

const CATEGORIES = [
  { id: 'cat-espresso', name: 'اسپرسو بار', description: 'قهوه‌های تلخ و پرکافئین', menuOrder: 10, menuSourceId: 'cat:espresso' },
  { id: 'cat-milk', name: 'شیر و قهوه', description: 'لاته، کاپوچینو و فلت وایت', menuOrder: 20, menuSourceId: 'cat:milk' },
  { id: 'cat-cold', name: 'نوشیدنی سرد', description: null, menuOrder: 30, menuSourceId: 'cat:cold' },
  { id: 'cat-dessert', name: 'دسر و شیرینی', description: null, menuOrder: 40, menuSourceId: 'cat:dessert' },
]

const withTerms = (product, locale) => ({
  ...product,
  title:
    locale === 'en'
      ? {
          'demo-espresso': 'Single espresso',
          'demo-americano': 'Americano',
          'demo-latte': 'Latte',
          'demo-cappuccino': 'Cappuccino',
          'demo-cold-brew': 'Cold brew',
          'demo-iced-latte': 'Iced latte',
          'demo-cheesecake': 'New York cheesecake',
          'demo-croissant': 'Butter croissant',
        }[product.id] ?? product.title
      : product.title,
  terms: (product.categoryIds ?? []).map((id) => ({ id, name: CATEGORIES.find((c) => c.id === id)?.name })),
})

export class DemoClient {
  constructor(config, siteOrigin) {
    this.config = config
    this.siteOrigin = siteOrigin ?? 'http://localhost:3000'
    this.orders = new Map()
  }

  async getSite() {
    return { ...DEMO_SITE, media: { ...DEMO_SITE.media, origin: this.siteOrigin } }
  }

  async getPage({ slug }) {
    if (slug !== 'home' && slug !== 'menu') return null
    return {
      id: 'demo-home',
      title: 'کافه رستوران',
      slug: 'home',
      hero: {
        type: 'lowImpact',
        richText: {
          root: {
            type: 'root',
            children: [
              {
                type: 'paragraph',
                children: [
                  {
                    type: 'text',
                    text: 'قهوهٔ تازه، منوی POS و سفارش از روی میز — همه از Eshobe CMS خوانده می‌شود.',
                  },
                ],
              },
            ],
          },
        },
      },
      layout: [
        {
          id: 'block-cafe-menu',
          blockType: 'productGrid',
          mode: 'cafe',
          populateBy: 'collection',
          limit: 100,
          columns: '3',
          showBuyButton: true,
          heading: 'منوی کافه',
          intro: 'همهٔ اقلام از منوی POS خوانده می‌شوند؛ افزودنی‌ها و موجودی به‌روز است.',
        },
      ],
      meta: { description: 'منوی کافه رستوران با اتصال به Eshobe CMS' },
      _status: 'published',
    }
  }

  async getPageById() {
    return null
  }

  async listProducts({ locale = 'fa', limit = 100, ids = null, cafe = false }) {
    let rows = PRODUCTS.map((product) => withTerms(product, locale))
    if (ids?.length) rows = rows.filter((product) => ids.includes(product.id))
    if (!cafe && !ids?.length) rows = [...rows].sort((a, b) => a.menuOrder - b.menuOrder)
    return rows.slice(0, limit)
  }

  async getProductBySlug({ slug, locale }) {
    return this.listProducts({ locale }).then((rows) => rows.find((product) => product.slug === slug) ?? null)
  }

  async getCafeTaxonomy() {
    return { id: 'demo-taxonomy', key: 'cafe_menu_category' }
  }

  async getCafeTerms({ locale }) {
    return CATEGORIES.map((category) => ({
      ...category,
      name: locale === 'en' ? { 'cat-espresso': 'Espresso bar', 'cat-milk': 'Milk & coffee', 'cat-cold': 'Cold drinks', 'cat-dessert': 'Dessert' }[category.id] ?? category.name : category.name,
    }))
  }

  async listPageSlugs() {
    return [
      { slug: 'home', updatedAt: new Date(0).toISOString() },
      { slug: 'menu', updatedAt: new Date(0).toISOString() },
    ]
  }

  async listPostSlugs() {
    return []
  }

  async listPosts() {
    return []
  }

  async getPostBySlug() {
    return null
  }

  async searchPosts() {
    return []
  }

  async getNavigation() {
    return {
      header: [
        { link: { type: 'custom', url: '/', label: 'خانه' } },
        { link: { type: 'custom', url: '/menu', label: 'منو' } },
      ],
      footer: [{ link: { type: 'custom', url: '/menu', label: 'منو' } }],
    }
  }

  async getOrder({ id }) {
    return this.orders.get(id) ?? null
  }

  async getStore() {
    return { currency: 'IRT', paymentProvider: 'counter', paymentInstructions: null }
  }

  async getRedirects() {
    return []
  }

  createOrder(order) {
    this.orders.set(order.id, order)
    return order
  }

  invalidate() {
    return 0
  }

  siteId() {
    return DEMO_SITE.id
  }
}


/**
 * Page composition: what each route renders, from CMS reads to a full document.
 *
 * Route coverage mirrors the platform's own site router (THEME_API.md §11): home,
 * CMS pages, the blog, search, product detail, the café menu at both `/` and `/menu`,
 * and the signed receipt. Unknown paths are a 404 — never a blank 200.
 */
import { formatDate, localeHref, pagePath, postPath, productPath } from './runtime.js'
import { escapeHtml as e } from './http.js'
import { renderDocument } from './views/layout.js'
import { mediaBlockHtml, renderBlocks } from './views/page.js'
import { productView, renderCatalog, renderMenu, categoryIdsFor } from './views/menu.js'
import { renderReceipt } from './views/receipt.js'
import { notFoundPage, errorPage, noticePage } from './views/errors.js'
import { groupMenu, menuSort, toCategory } from './cafe.js'
import { renderLexical, lexicalText } from './lexical.js'
import { verifyOrderReceipt } from './receipt.js'
import { mediaAlt, mediaUrl } from './media.js'

/** Remember every product view rendered on this page, for the browser cart island. */
const collectViews = (ctx, views) => {
  const map = new Map((ctx.menuViews ?? []).map((view) => [view.id, view]))
  for (const view of views) map.set(view.id, view)
  ctx.menuViews = [...map.values()]
  return views
}

/** Rich text can embed media blocks; give the lexical renderer a media resolver. */
const rich = (ctx) => ({
  ...ctx,
  renderMediaBlock: (fields) => mediaBlockHtml(fields, ctx),
})

const themeData = (ctx) => ({
  locale: ctx.locale,
  defaultLocale: ctx.site.defaultLocale,
  currency: ctx.site.store.currency,
  siteId: ctx.site.id,
  demo: ctx.demo,
  cafe: Boolean(ctx.cafe),
  hasTableToken: Boolean(ctx.tableToken),
  paymentMethods: Array.isArray(ctx.site.payments?.methods) ? ctx.site.payments.methods : [],
  estimateUrl: '/api/cart/estimate',
  checkoutUrl: '/api/checkout',
  products: ctx.menuViews ?? [],
  strings: ctx.t,
})

/**
 * The POS-owned menu, grouped as the printed menu is.
 * Categories come from the reserved `cafe_menu_category` taxonomy; items that carry
 * none fall into one trailing section.
 */
export const menuData = async ({ client, ctx, cafe, limit = 100 }) => {
  const products = await client.listProducts({ locale: ctx.locale, limit, cafe })
  let categories = []
  let categoryIds = new Set()

  if (cafe) {
    const taxonomy = await client.getCafeTaxonomy(ctx.locale)
    const terms = await client.getCafeTerms({ taxonomyId: taxonomy?.id, locale: ctx.locale })
    categories = menuSort(terms.map(toCategory))
    categoryIds = new Set(categories.map((category) => category.id))
  }

  const items = menuSort(
    products.map((product) => ({
      ...product,
      categoryIds: categoryIdsFor(product, categoryIds),
    })),
  )

  return {
    items,
    categories,
    sections: cafe
      ? groupMenu(items, categories, { otherLabel: ctx.locale === 'fa' ? 'سایر' : 'Other' })
      : [{ id: 'catalog', name: '', description: null, products: items }],
  }
}

const renderGridBlock = async ({ block, ctx, client }) => {
  const cafe = block.mode === 'cafe'
  const limit = Math.min(100, Math.max(1, Number(block.limit) || (cafe ? 100 : 6)))
  const showBuyButton = block.showBuyButton !== false
  const columns = ['2', '3', '4'].includes(String(block.columns)) ? String(block.columns) : '3'

  if (block.populateBy === 'selection' && Array.isArray(block.products) && block.products.length) {
    const ids = block.products.map((product) => (product && typeof product === 'object' ? product.id : product)).filter(Boolean)
    const products = await client.listProducts({ locale: ctx.locale, ids, limit: ids.length })
    const views = collectViews(ctx, products.map((product) => productView(product, ctx, { showBuyButton })))
    ctx.cafe = ctx.cafe || views.some((view) => view.usesCart)
    return renderCatalog({ ctx, heading: block.heading, intro: block.intro, productViews: views, columns })
  }

  if (!cafe) {
    const products = await client.listProducts({ locale: ctx.locale, limit, cafe: false })
    const views = collectViews(ctx, products.map((product) => productView(product, ctx, { showBuyButton })))
    ctx.cafe = ctx.cafe || views.some((view) => view.usesCart)
    return renderCatalog({ ctx, heading: block.heading, intro: block.intro, productViews: views, columns })
  }

  const data = await menuData({ client, ctx, cafe: true, limit })
  const views = collectViews(ctx, data.items.map((product) => productView(product, ctx, { showBuyButton })))
  ctx.cafe = ctx.cafe || views.some((view) => view.usesCart)
  return renderMenu({
    ctx,
    heading: block.heading,
    intro: block.intro,
    sections: data.sections,
    productViews: views,
    columns,
    empty: data.items.length === 0,
  })
}

/** Posts shown by an `archive` block, in the shape the view expects. */
const archiveFor = async ({ blocks, ctx, client }) => {
  if (!(Array.isArray(blocks) ? blocks : []).some((block) => block?.blockType === 'archive')) return
  const posts = await client.listPosts({ locale: ctx.locale, limit: 6 }).catch(() => [])
  ctx.archivePosts = posts.map((post) => ({
    title: post.title,
    href: localeHref(postPath(post.slug), ctx.locale, ctx.site.defaultLocale),
    excerpt: post.meta?.description ?? '',
    dateLabel: post.publishedAt ? formatDate(post.publishedAt, ctx.locale) : '',
  }))
}

const gridsFor = async ({ blocks, ctx, client }) => {
  const grids = new Map()
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (block?.blockType !== 'productGrid' || !block.id) continue
    try {
      grids.set(String(block.id), await renderGridBlock({ block, ctx, client }))
    } catch (error) {
      console.warn(JSON.stringify({ event: 'product_grid_failed', blockId: block.id, message: error.message }))
      grids.set(String(block.id), '')
    }
  }
  return grids
}

/** The menu a café site shows when its home page has no `productGrid` block. */
const fallbackMenu = async ({ ctx, client }) => {
  const cafe = await menuData({ client, ctx, cafe: true })
  if (cafe.items.length) {
    const views = collectViews(ctx, cafe.items.map((product) => productView(product, ctx)))
    return renderMenu({
      ctx,
      heading: ctx.menuTitle,
      intro: '',
      sections: cafe.sections,
      productViews: views,
      columns: '3',
    })
  }

  const catalog = await menuData({ client, ctx, cafe: false, limit: 12 })
  if (!catalog.items.length) return ''
  const views = collectViews(ctx, catalog.items.map((product) => productView(product, ctx)))
  return renderCatalog({ ctx, heading: ctx.menuTitle, intro: '', productViews: views, columns: '3' })
}

const heroHtml = (page, ctx) => {
  const hero = page.hero ?? {}
  const media = mediaUrl(hero.media, ctx.site.media.origin, 'large')
  const body = renderLexical(hero.richText, rich(ctx))
  if (!body && !media && !page.title) return ''
  return `<header class="page-head">
    ${page.title ? `<h1>${e(page.title)}</h1>` : ''}
    ${body}
    ${media ? `<img class="page-head__media" src="${e(media)}" alt="${e(mediaAlt(hero.media, page.title))}" loading="lazy" decoding="async">` : ''}
  </header>`
}

const documentFor = ({ ctx, title, description, body, canonicalPath, status = 200, noindex = false }) => ({
  status,
  html: renderDocument({
    ctx,
    title,
    description,
    body,
    canonicalPath,
    noindex,
    data: themeData(ctx),
  }),
})

const homePageFor = async (client, ctx) => {
  const binding = ctx.site.themeRuntime?.bindings?.home
  const id =
    typeof binding === 'string'
      ? binding
      : binding && typeof binding === 'object'
        ? binding.value && typeof binding.value === 'object'
          ? binding.value.id
          : (binding.value ?? binding.id)
        : null
  const page = id ? await client.getPageById({ id: String(id), locale: ctx.locale }) : null
  return page ?? (await client.getPage({ slug: 'home', locale: ctx.locale }))
}

/**
 * Home. If the bound page exists its blocks render; when it carries no `productGrid`
 * the café menu is appended, so a storefront is never an empty page because an
 * editor has not built the block yet.
 */
export const renderHome = async ({ ctx, client, canonicalPath = '/' }) => {
  const page = await homePageFor(client, ctx)
  const chunks = []

  if (page) chunks.push(heroHtml(page, ctx))

  const blocks = page?.layout ?? []
  await archiveFor({ blocks, ctx, client })
  const grids = await gridsFor({ blocks, ctx, client })
  if (blocks.length) chunks.push(renderBlocks(blocks, ctx, grids))

  const hasGrid = [...grids.values()].some((html) => html)
  if (!hasGrid) chunks.push(await fallbackMenu({ ctx, client }))

  const title = page?.meta?.title || page?.title || ctx.site.branding?.displayName || ctx.site.name
  const description =
    page?.meta?.description || (page?.hero?.richText ? lexicalText(page.hero.richText) : '')

  return documentFor({ ctx, title, description, body: chunks.join(''), canonicalPath })
}

/** `/menu` is a first-class route: table QRs point at it and a page may shadow it. */
export const renderMenuRoute = async ({ ctx, client }) => {
  const page = await client.getPage({ slug: 'menu', locale: ctx.locale })
  if (page) {
    await archiveFor({ blocks: page.layout, ctx, client })
    const grids = await gridsFor({ blocks: page.layout ?? [], ctx, client })
    const chunks = [heroHtml(page, ctx), renderBlocks(page.layout ?? [], ctx, grids)]
    if (![...grids.values()].some((html) => html)) chunks.push(await fallbackMenu({ ctx, client }))
    return documentFor({
      ctx,
      title: page.meta?.title || page.title || ctx.menuTitle,
      description: page.meta?.description || '',
      body: chunks.join(''),
      canonicalPath: '/menu',
    })
  }
  return renderHome({ ctx, client, canonicalPath: '/menu' })
}

/** The block a menu page renders when the CMS page has no grid of its own. */

/** A CMS page at `/<slug>`. */
export const renderCmsPage = async ({ ctx, client, slug }) => {
  if (slug === 'home') return renderHome({ ctx, client })
  const page = await client.getPage({ slug, locale: ctx.locale })
  if (!page) return null

  await archiveFor({ blocks: page.layout, ctx, client })
  const grids = await gridsFor({ blocks: page.layout ?? [], ctx, client })
  const body = `${heroHtml(page, ctx)}${renderBlocks(page.layout ?? [], ctx, grids)}`

  return documentFor({
    ctx,
    title: page.meta?.title || page.title,
    description: page.meta?.description || '',
    body,
    canonicalPath: pagePath(slug),
    noindex: page.meta?.noindex === true,
  })
}

export const renderProductPage = async ({ ctx, client, slug }) => {
  const product = await client.getProductBySlug({ slug, locale: ctx.locale })
  if (!product) return null

  const view = productView(product, ctx)
  collectViews(ctx, [view])
  ctx.cafe = ctx.cafe || view.usesCart

  const image = mediaUrl(product.image, ctx.site.media.origin, 'large')
  const gallery = (Array.isArray(product.gallery) ? product.gallery : [])
    .map((item) => mediaUrl(item, ctx.site.media.origin, 'medium'))
    .filter(Boolean)

  const action = view.hideAction
    ? ''
    : view.productType === 'external' && view.externalUrl
      ? `<a class="button button--primary" href="${e(view.externalUrl)}" target="_blank" rel="noopener noreferrer">${e(view.buttonText)}</a>`
      : view.purchasable
        ? `<button class="button button--primary" type="button" data-order="${e(view.id)}">${e(view.usesCart ? ctx.t.addToOrder : ctx.t.buy)}</button>`
        : `<span class="badge badge--muted">${e(view.availabilityLabel)}</span>`

  const body = `<article class="product-detail">
    <nav class="breadcrumb" aria-label="breadcrumb"><a href="${e(localeHref('/', ctx.locale, ctx.site.defaultLocale))}">${e(ctx.t.home)}</a> / <a href="${e(localeHref('/menu', ctx.locale, ctx.site.defaultLocale))}">${e(ctx.t.menu)}</a></nav>
    <div class="product-detail__grid">
      <div class="product-detail__media">${
        image
          ? `<img src="${e(image)}" alt="${e(mediaAlt(product.image, product.title))}" decoding="async">`
          : `<span class="menu-card__monogram" aria-hidden="true">${e(String(product.title ?? '').charAt(0))}</span>`
      }</div>
      <div class="product-detail__body">
        <h1>${e(view.title)}</h1>
        ${view.summary ? `<p class="product-detail__summary">${e(view.summary)}</p>` : ''}
        <p class="product-detail__price">${e(view.priceLabel)}${
          view.compareAtLabel ? ` <s>${e(view.compareAtLabel)}</s>` : ''
        }</p>
        ${view.availability === 'available' ? '' : `<p class="badge badge--muted">${e(view.availabilityLabel)}</p>`}
        <div class="product-detail__actions">${action}</div>
        ${gallery.length ? `<div class="product-detail__gallery">${gallery.map((url) => `<img src="${e(url)}" alt="" loading="lazy" decoding="async">`).join('')}</div>` : ''}
        ${renderLexical(product.body, rich(ctx))}
      </div>
    </div>
  </article>`

  return documentFor({
    ctx,
    title: product.metaTitle || view.title,
    description: product.metaDescription || view.summary,
    body,
    canonicalPath: productPath(slug),
    noindex: product.noindex === true,
  })
}

const postDate = (post, locale) => (post.publishedAt ? formatDate(post.publishedAt, locale) : '')

export const renderPosts = async ({ ctx, client }) => {
  const posts = await client.listPosts({ locale: ctx.locale, limit: 12 })
  const body = `<section class="blog">
    <header class="page-head"><h1>${e(ctx.t.posts)}</h1></header>
    ${
      posts.length
        ? `<div class="post-list">${posts
            .map(
              (post) => `<article class="post-card">
                ${post.meta?.image ? `<img src="${e(mediaUrl(post.meta.image, ctx.site.media.origin, 'small') ?? '')}" alt="" loading="lazy" decoding="async">` : ''}
                <h2><a href="${e(localeHref(postPath(post.slug), ctx.locale, ctx.site.defaultLocale))}">${e(post.title)}</a></h2>
                ${post.meta?.description ? `<p>${e(post.meta.description)}</p>` : ''}
                ${post.publishedAt ? `<time datetime="${e(post.publishedAt)}">${e(postDate(post, ctx.locale))}</time>` : ''}
              </article>`,
            )
            .join('')}</div>`
        : `<p class="empty">${e(ctx.t.noPosts)}</p>`
    }
  </section>`
  return documentFor({ ctx, title: ctx.t.posts, description: '', body, canonicalPath: '/posts' })
}

export const renderPost = async ({ ctx, client, slug }) => {
  const post = await client.getPostBySlug({ slug, locale: ctx.locale })
  if (!post) return null
  const body = `<article class="post">
    <header class="page-head">
      <h1>${e(post.title)}</h1>
      ${post.publishedAt ? `<time datetime="${e(post.publishedAt)}">${e(postDate(post, ctx.locale))}</time>` : ''}
    </header>
    ${post.heroImage ? `<img class="post__hero" src="${e(mediaUrl(post.heroImage, ctx.site.media.origin, 'large') ?? '')}" alt="${e(mediaAlt(post.heroImage, post.title))}" decoding="async">` : ''}
    ${renderLexical(post.content, rich(ctx))}
  </article>`
  return documentFor({
    ctx,
    title: post.meta?.title || post.title,
    description: post.meta?.description || '',
    body,
    canonicalPath: postPath(slug),
  })
}

export const renderSearch = async ({ ctx, client, term }) => {
  const query = String(term ?? '').trim()
  const posts = query ? await client.searchPosts({ term: query, locale: ctx.locale }) : []
  const body = `<section class="blog">
    <header class="page-head"><h1>${e(ctx.t.search)}${query ? `: ${e(query)}` : ''}</h1></header>
    <form class="search-form" method="get" action="${e(localeHref('/search', ctx.locale, ctx.site.defaultLocale))}" role="search">
      <input type="search" name="q" value="${e(query)}" placeholder="${e(ctx.t.searchPlaceholder)}" aria-label="${e(ctx.t.search)}">
      <button class="button button--primary" type="submit">${e(ctx.t.search)}</button>
    </form>
    ${
      posts.length
        ? `<div class="post-list">${posts
            .map(
              (post) =>
                `<article class="post-card"><h2><a href="${e(localeHref(postPath(post.slug), ctx.locale, ctx.site.defaultLocale))}">${e(post.title)}</a></h2>${
                  post.meta?.description ? `<p>${e(post.meta.description)}</p>` : ''
                }</article>`,
            )
            .join('')}</div>`
        : ''
    }
  </section>`
  return documentFor({ ctx, title: ctx.t.search, description: '', body, canonicalPath: '/search', noindex: true })
}

/**
 * The receipt. The signature is verified *before* the credentialed order read, so an
 * unsigned guess is a 404 and never an oracle (theme-cafe-menu.md §5).
 */
export const renderReceiptPage = async ({ ctx, client, orderId, receipt, config }) => {
  const t = ctx.t
  if (!config.receiptSecret) {
    return {
      status: 503,
      html: noticePage({
        status: 503,
        site: ctx.site,
        locale: ctx.locale,
        title: t.receiptUnconfigured,
        body: `<p>${e(t.receiptUnconfiguredBody)}</p>`,
      }).html,
    }
  }

  if (!/^[A-Za-z0-9-]{8,64}$/.test(String(orderId ?? ''))) {
    const page = notFoundPage({ site: ctx.site, locale: ctx.locale, demo: ctx.demo, t })
    return page
  }

  const verified = verifyOrderReceipt({
    orderId: String(orderId),
    receipt: typeof receipt === 'string' ? receipt : '',
    siteId: String(ctx.site.id),
    secret: config.receiptSecret,
  })
  if (!verified) {
    return {
      status: 404,
      html: noticePage({
        status: 404,
        site: ctx.site,
        locale: ctx.locale,
        title: t.receiptInvalid,
        body: `<p>${e(t.receiptInvalidBody)}</p>`,
      }).html,
    }
  }

  const order = await client.getOrder({ id: String(orderId), locale: ctx.locale })
  if (!order) {
    const missing = notFoundPage({ site: ctx.site, locale: ctx.locale, demo: ctx.demo, t })
    return { status: 404, html: missing.html }
  }

  const store = await client.getStore({ locale: ctx.locale }).catch(() => null)
  const body = renderReceipt({
    order,
    instructions: store?.paymentInstructions ?? null,
    site: ctx.site,
    locale: ctx.locale,
    t,
    demo: ctx.demo,
  })

  return {
    status: 200,
    html: renderDocument({
      ctx,
      title: `${t.receipt} ${order.reference ?? ''}`.trim(),
      description: '',
      body,
      canonicalPath: null,
      noindex: true,
      data: themeData(ctx),
      bodyClass: 'receipt-page',
    }),
    headers: { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
  }
}

export { errorPage }

/**
 * The document shell: design tokens, locale direction, navigation, cart island.
 *
 * Design tokens are emitted exactly as `GET /api/site` returns them
 * (`themeCss(site.theme)`); this theme adds layout only and never overrides the
 * site's colours, radius or line-height.
 */
import { dirFor, localeHref, pagePath, postPath, productPath, themeCss } from '../runtime.js'
import { escapeHtml as e, jsonScript } from '../http.js'

export const asset = (name, version) => `/${name}?v=${version}`

const absolute = (origin, path) => (origin ? new URL(path, origin).toString() : path)

/** Resolve one header/footer `navItems[].link` to a site-relative href. */
export const linkHref = (link, site, locale) => {
  if (!link || typeof link !== 'object') return null
  const href = (path) => localeHref(path, locale, site.defaultLocale)

  if (link.type === 'custom') {
    const url = typeof link.url === 'string' ? link.url.trim() : ''
    if (!url) return null
    if (/^https?:\/\//i.test(url)) return url
    return href(url.startsWith('/') ? url : `/${url}`)
  }

  const reference = link.reference
  if (!reference || typeof reference !== 'object') return null
  const doc = reference.value
  if (!doc || typeof doc !== 'object') return null
  const slug = doc.slug

  switch (reference.relationTo) {
    case 'pages':
      return href(pagePath(slug))
    case 'posts':
      return slug ? href(postPath(slug)) : null
    case 'products':
      return slug ? href(productPath(slug)) : null
    default:
      return null
  }
}

const navHtml = (items, ctx, className) => {
  const { site, locale } = ctx
  const links = (Array.isArray(items) ? items : [])
    .map((item) => {
      const link = item?.link ?? item
      const href = linkHref(link, site, locale)
      const label = link?.label || link?.reference?.value?.title
      if (!href || !label) return ''
      const newTab = link.newTab === true ? ' target="_blank" rel="noopener noreferrer"' : ''
      const current = href === ctx.path ? ' aria-current="page"' : ''
      return `<li><a href="${e(href)}"${newTab}${current}>${e(label)}</a></li>`
    })
    .filter(Boolean)
    .join('')
  return links ? `<ul class="${className}">${links}</ul>` : ''
}

const brandHtml = (ctx) => {
  const { site, locale, assets } = ctx
  const branding = site.branding ?? {}
  const logo = branding.primaryLogo
  const name = branding.displayName || site.name || site.domain
  const src = logo?.url ? absolute(site.media.origin, logo.url) : null
  const mark = src
    ? `<img class="brand__logo" src="${e(src)}" alt="${e(logo.alt || name)}" width="${e(logo.width ?? '')}" height="${e(logo.height ?? '')}" decoding="async">`
    : `<span class="brand__name" aria-hidden="true">${e(name)}</span>`

  return `<a class="brand" href="${e(localeHref('/', locale, site.defaultLocale))}">
    ${mark}
    <span class="brand__text"><span class="brand__title">${e(name)}</span>${
      branding.tagline ? `<span class="brand__tagline">${e(branding.tagline)}</span>` : ''
    }</span>
  </a>`
}

/** A language switcher that only offers locales the site actually serves. */
const languageHtml = (ctx) => {
  const locales = ctx.site.availableLocales ?? []
  if (locales.length < 2) return ''
  const items = locales
    .map((code) => {
      const href = localeHref(ctx.unescapedPath ?? '/', code, ctx.site.defaultLocale)
      const active = code === ctx.locale
      return `<li><a href="${e(href)}" hreflang="${e(code)}"${active ? ' aria-current="true"' : ''}>${code.toUpperCase()}</a></li>`
    })
    .join('')
  return `<nav class="language" aria-label="${e(ctx.t.language)}"><ul>${items}</ul></nav>`
}

const demoBanner = (ctx) =>
  ctx.demo ? `<div class="banner banner--demo" role="status">${e(ctx.t.demoBanner)}</div>` : ''

const cartButton = (ctx) =>
  ctx.cafe || ctx.usesCart
    ? `<button class="cart-button" id="cart-button" type="button" aria-haspopup="dialog" aria-controls="cart-drawer">
        <span>${e(ctx.t.cart)}</span>
        <span class="cart-button__count" id="cart-count">${ctx.locale === 'fa' ? '۰' : '0'}</span>
      </button>`
    : ''

/**
 * @param {object} options
 * @param {object} options.ctx       request context (site, locale, t, nav, origin, assets…)
 * @param {string} options.title
 * @param {string} options.body      already-escaped HTML for <main>
 */
export const renderDocument = ({
  ctx,
  title,
  description = '',
  body,
  canonicalPath,
  noindex = false,
  data = null,
  bodyClass = '',
}) => {
  const { site, locale, t, origin, assets } = ctx
  const dir = dirFor(locale)
  const siteName = site.branding?.displayName || site.name || site.domain
  const fullTitle = title && title !== siteName ? `${title} — ${siteName}` : siteName
  const canonical = canonicalPath ? absolute(origin ?? site.media.origin, canonicalPath) : null

  const alternates = (site.availableLocales ?? [])
    .map((code) => {
      const href = absolute(origin ?? site.media.origin, localeHref(canonicalPath ?? '/', code, site.defaultLocale))
      return `<link rel="alternate" hreflang="${e(code)}" href="${e(href)}">`
    })
    .join('')

  return `<!doctype html>
<html lang="${e(locale)}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(fullTitle)}</title>
${description ? `<meta name="description" content="${e(description)}">` : ''}
${noindex ? '<meta name="robots" content="noindex, nofollow">' : ''}
${canonical ? `<link rel="canonical" href="${e(canonical)}">` : ''}
<meta property="og:site_name" content="${e(siteName)}">
<meta property="og:title" content="${e(fullTitle)}">
<meta property="og:type" content="website">
${canonical ? `<meta property="og:url" content="${e(canonical)}">` : ''}
${description ? `<meta property="og:description" content="${e(description)}">` : ''}
${alternates}
<meta name="theme-color" content="${e(site.theme?.primary ?? '#ffffff')}">
<style>${themeCss(site.theme)}</style>
<link rel="stylesheet" href="${asset('app.css', assets.css)}">
<script type="application/json" id="theme-data">${jsonScript(data ?? {})}</script>
</head>
<body class="${e(bodyClass)}">
<a class="skip" href="#main">${e(t.skip)}</a>
${demoBanner(ctx)}
<header class="site-header">
  <div class="shell site-header__inner">
    ${brandHtml(ctx)}
    <nav class="site-nav" aria-label="${e(t.menu)}">${navHtml(ctx.nav?.header, ctx, 'site-nav__list')}</nav>
    <div class="site-header__actions">
      ${languageHtml(ctx)}
      ${cartButton(ctx)}
    </div>
  </div>
</header>
<main id="main">${body}</main>
<footer class="site-footer">
  <div class="shell site-footer__inner">
    <p class="site-footer__brand">${e(siteName)}</p>
    ${navHtml(ctx.nav?.footer, ctx, 'site-footer__list')}
  </div>
</footer>
<div class="drawer" id="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-heading" hidden>
  <div class="drawer__backdrop" data-close-drawer></div>
  <section class="drawer__panel" tabindex="-1">
    <header class="drawer__head">
      <h2 id="cart-heading">${e(t.cart)}</h2>
      <button type="button" class="icon-button" data-close-drawer aria-label="${e(t.close)}">×</button>
    </header>
    <div class="drawer__body" id="cart-body"></div>
    <p class="checkout-form__status" id="cart-status" role="alert"></p>
    <form class="checkout-form" id="checkout-form" novalidate hidden>
      <div class="checkout-form__fields">
        <label class="field"><span>${e(t.name)}</span><input name="name" autocomplete="name" required maxlength="200"></label>
        <label class="field"><span>${e(t.phone)}</span><input name="phone" inputmode="tel" autocomplete="tel" dir="ltr" required placeholder="09xxxxxxxxx" maxlength="20"></label>
      </div>
      <fieldset class="choice" id="service-choice" hidden>
        <legend>${e(t.serviceMode)}</legend>
        <div class="choice__options" id="service-options"></div>
      </fieldset>
      <fieldset class="choice" id="payment-choice" hidden>
        <legend>${e(t.payment)}</legend>
        <div class="choice__options" id="payment-options"></div>
      </fieldset>
      <label class="field"><span>${e(t.note)}</span><textarea name="note" rows="2" maxlength="500"></textarea></label>
      <p class="checkout-form__status" id="checkout-status" role="status" aria-live="polite"></p>
      <button type="submit" class="button button--primary" id="checkout-submit">${e(t.checkout)}</button>
    </form>
    <p class="drawer__hint">${e(t.pricesFromCms)}</p>
  </section>
</div>
<div class="sheet" id="product-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" hidden>
  <div class="sheet__backdrop" data-close-sheet></div>
  <section class="sheet__panel" tabindex="-1">
    <header class="sheet__head">
      <h2 id="sheet-title"></h2>
      <button type="button" class="icon-button" data-close-sheet aria-label="${e(t.close)}">×</button>
    </header>
    <div class="sheet__body" id="sheet-body"></div>
    <p class="sheet__status" id="sheet-status" role="alert"></p>
  </section>
</div>
<script type="module" src="${asset('app.js', assets.js)}"></script>
</body>
</html>`
}

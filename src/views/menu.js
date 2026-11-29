/**
 * The menu: server-rendered items, POS category order, add-on definitions.
 *
 * Everything that costs money is decided on the server (names, prices, add-on deltas,
 * availability). The browser only assembles a draft basket and posts it back as
 * product ids + option ids; the CMS re-prices at checkout.
 */
import { formatPrice } from '../runtime.js'
import { mediaAlt, mediaUrl } from '../media.js'
import { escapeHtml as e } from '../http.js'
import { activeVariations, availabilityFor, basePrice, sanitizeModifierGroups } from '../cafe.js'

const availabilityLabel = (availability, t) =>
  availability === 'sold_out' ? t.soldOut : availability === 'unavailable' ? t.unavailable : ''

/** The projection the browser receives: ids, integer prices, labels, bounds. */
export const productView = (product, ctx, { showBuyButton = true } = {}) => {
  const { locale, currency, site, cafe } = ctx
  const variations = activeVariations(product).map((variation) => {
    const state = availabilityFor(product, variation.key)
    return {
      key: variation.key,
      label: variation.label,
      price: variation.price,
      priceLabel: variation.price === null ? '' : formatPrice(variation.price, currency, locale),
      availability: state,
      availabilityLabel: availabilityLabel(state, ctx.t),
      purchasable: state === 'available',
    }
  })

  const modifiers = (product.menuSourceSystem ? sanitizeModifierGroups(product.modifierGroups) : []).map((group) => ({
    id: group.sourceId,
    label: group.label,
    min: group.min,
    max: group.max,
    required: group.required,
    options: group.options.map((option) => ({
      id: option.sourceId,
      label: option.label,
      delta: option.priceDelta,
      deltaLabel: option.priceDelta === 0 ? '' : formatPrice(option.priceDelta, currency, locale),
    })),
  }))

  const productType = product.productType || 'simple'
  const lowestVariation =
    variations.length && variations.every((variation) => Number.isSafeInteger(variation.price))
      ? variations.reduce((lowest, variation) => (variation.price < lowest.price ? variation : lowest), variations[0])
      : null
  const kind = product.menuSourceSystem ? 'cafe' : productType
  const availability = availabilityFor(product)
  // Café items are always ordered through the basket; a catalogue `simple`/`variable`
  // product uses the documented single-product checkout form.
  const usesCart = Boolean(cafe || product.menuSourceSystem)
  const purchasable =
    availability === 'available' && !['grouped', 'external'].includes(productType) && basePrice(product, null) !== null

  return {
    id: String(product.id),
    title: product.title ?? '',
    summary: product.summary ?? '',
    kind,
    usesCart,
    productType,
    price: basePrice(product, null),
    // A variable product's parent price is catalogue metadata; the buyer picks a
    // variation price, so the card says "from" instead of pretending otherwise.
    priceLabel:
      productType === 'variable' && lowestVariation
        ? `${ctx.t.from} ${lowestVariation.priceLabel}`
        : basePrice(product, null) === null
          ? ''
          : formatPrice(product.price, currency, locale),
    compareAtLabel:
      Number.isSafeInteger(product.compareAtPrice) && product.compareAtPrice > 0
        ? formatPrice(product.compareAtPrice, currency, locale)
        : '',
    image: product.image
      ? {
          url: mediaUrl(product.image, site.media.origin, 'medium'),
          alt: mediaAlt(product.image, product.title),
        }
      : null,
    availability,
    availabilityLabel: availabilityLabel(availability, ctx.t),
    purchasable,
    hideAction: showBuyButton === false,
    variations,
    modifiers,
    externalUrl: typeof product.externalUrl === 'string' ? product.externalUrl : null,
    buttonText: product.buttonText || ctx.t.buy,
  }
}

/** Terms are only café categories when they belong to the reserved taxonomy. */
export const categoryIdsFor = (product, categoryIds) => {
  const terms = Array.isArray(product.terms) ? product.terms : []
  return terms
    .map((term) => (term && typeof term === 'object' ? String(term.id ?? '') : String(term ?? '')))
    .filter((id) => id && categoryIds.has(id))
}

const cardMedia = (view) =>
  view.image?.url
    ? `<img class="menu-card__image" src="${e(view.image.url)}" alt="${e(view.image.alt)}" loading="lazy" decoding="async">`
    : `<span class="menu-card__monogram" aria-hidden="true">${e(view.title.trim().charAt(0) || '·')}</span>`

const cardAction = (view, ctx) => {
  if (view.hideAction) return ''
  if (view.productType === 'external' && view.externalUrl) {
    return `<a class="button button--ghost" href="${e(view.externalUrl)}" target="_blank" rel="noopener noreferrer">${e(view.buttonText)}</a>`
  }
  if (view.productType === 'grouped') return ''
  const disabled = view.purchasable ? '' : ' disabled'
  const label = view.availability === 'available' ? (view.usesCart ? ctx.t.add : ctx.t.buy) : view.availabilityLabel
  return `<button class="button button--primary" type="button" data-order="${e(view.id)}"${disabled}>${e(label)}</button>`
}

export const menuCard = (view, ctx) => `
<article class="menu-card${view.purchasable ? '' : ' menu-card--unavailable'}" id="product-${e(view.id)}" data-product="${e(view.id)}">
  <div class="menu-card__media">${cardMedia(view)}</div>
  <div class="menu-card__body">
    <div class="menu-card__head">
      <h3 class="menu-card__title">${e(view.title)}</h3>
      <p class="menu-card__price">${e(view.priceLabel)}${
        view.compareAtLabel ? `<s>${e(view.compareAtLabel)}</s>` : ''
      }</p>
    </div>
    ${view.summary ? `<p class="menu-card__summary">${e(view.summary)}</p>` : ''}
    <div class="menu-card__footer">
      ${
        view.availability === 'available'
          ? view.modifiers.length
            ? `<span class="menu-card__hint">${e(ctx.t.withAddOns)}</span>`
            : ''
          : `<span class="badge badge--muted">${e(view.availabilityLabel)}</span>`
      }
      ${cardAction(view, ctx)}
    </div>
  </div>
</article>`

/**
 * @param {object} options
 * @param {Array<{id:string,name:string,description?:string,products:object[]}>} options.sections
 */
export const renderMenu = ({ ctx, heading, intro, sections, productViews, columns = '3', empty = false }) => {
  const views = new Map(productViews.map((view) => [view.id, view]))
  const head =
    heading || intro
      ? `<header class="menu-head"><h2 class="menu-head__title">${e(heading || ctx.t.menuTitle)}</h2>${
          intro ? `<p class="menu-head__intro">${e(intro)}</p>` : ''
        }</header>`
      : ''

  if (empty || !sections.length) {
    return `<section class="menu" aria-label="${e(heading || ctx.t.menuTitle)}">${head}<p class="empty">${e(ctx.t.noProducts)}</p></section>`
  }

  const body = sections
    .map((section, index) => {
      const cards = section.products
        .map((product) => views.get(String(product.id)))
        .filter(Boolean)
        .map((view) => menuCard(view, ctx))
        .join('')
      const headingId = `menu-section-${index}`
      return `<section class="menu-section"${section.name ? ` aria-labelledby="${headingId}"` : ''}>
        ${
          section.name || section.description
            ? `<header class="menu-section__head">
          ${section.name ? `<h3 class="menu-section__title" id="${headingId}">${e(section.name)}</h3>` : ''}
          ${section.description ? `<p class="menu-section__intro">${e(section.description)}</p>` : ''}
        </header>`
            : ''
        }
        <div class="menu-grid menu-grid--${e(columns)}">${cards}</div>
      </section>`
    })
    .join('')

  return `<section class="menu" aria-label="${e(heading || ctx.t.menuTitle)}">${head}${body}</section>`
}

/** A catalogue block's items: one flat grid, no POS category sections. */
export const renderCatalog = ({ ctx, heading, intro, productViews, columns = '3', empty = false }) =>
  renderMenu({
    ctx,
    heading,
    intro,
    productViews,
    columns,
    empty,
    sections: productViews.length ? [{ id: 'catalog', name: '', products: productViews.map((view) => ({ id: view.id })) }] : [],
  })


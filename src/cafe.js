/**
 * Café menu rules, mirrored from the CMS (`src/lib/cafe-menu.ts`, `src/lib/cafe-order.ts`)
 * and the theme guide `docs/theme-cafe-menu.md`.
 *
 * These functions are a *preview*, not an authority: `POST /api/checkout` re-reads the
 * published product, re-prices every modifier and re-checks availability. Keeping the
 * same rules here means the buyer is never offered a choice checkout refuses.
 */

export const CAFE_MENU_TAXONOMY = 'cafe_menu_category'

/** Biza Miz sends 999 for "no limit"; the real ceiling is the group's option count. */
export const MAX_MENU_SELECTIONS = 999

/** A printed menu category, as `taxonomy-terms` returns it. */
export const toCategory = (term) => ({
  id: String(term.id),
  name: term.name ?? '',
  description: term.description ?? null,
  menuOrder: Number.isFinite(term.menuOrder) ? term.menuOrder : 0,
  sourceId: term.menuSourceId ?? String(term.id),
})

/** Accounting order: `menuOrder`, then the stable source id (never `-createdAt`). */
export const menuSort = (items) =>
  [...items].sort((a, b) => {
    const byOrder = (a.menuOrder ?? 0) - (b.menuOrder ?? 0)
    if (byOrder) return byOrder
    const left = String(a.sourceId ?? a.id ?? '')
    const right = String(b.sourceId ?? b.id ?? '')
    return left < right ? -1 : left > right ? 1 : 0
  })

/**
 * Availability is one decision, made exactly as the CMS makes it:
 * `menuAvailability` first, then tracked inventory. A tracked product with a missing
 * inventory figure is *unavailable*, not unlimited.
 */
export const menuAvailability = (product) => {
  if (product?.menuAvailability === 'sold_out') return 'sold_out'
  if (product?.menuAvailability && product.menuAvailability !== 'available') return 'unavailable'
  if (product?.trackInventory) {
    const inventory = product.inventory
    if (!Number.isSafeInteger(inventory) || inventory < 0) return 'unavailable'
    if (inventory === 0) return 'sold_out'
  }
  return 'available'
}

const isSafeInt = (value) => Number.isSafeInteger(value)

/**
 * Turn the CMS's `modifierGroups` into the only groups a buyer may see:
 * retired groups/options and empty groups are dropped, and `maxSelections: 999`
 * becomes the group's own option count.
 */
export const sanitizeModifierGroups = (rawGroups) => {
  const groups = []
  for (const raw of Array.isArray(rawGroups) ? rawGroups : []) {
    if (!raw || raw.active === false) continue
    if (typeof raw.sourceId !== 'string' || !raw.sourceId || typeof raw.label !== 'string' || !raw.label) continue

    const options = menuSort(
      (Array.isArray(raw.options) ? raw.options : [])
        .filter(
          (option) =>
            option &&
            option.active !== false &&
            typeof option.sourceId === 'string' &&
            option.sourceId &&
            typeof option.label === 'string' &&
            option.label &&
            isSafeInt(option.priceDelta),
        )
        .map((option) => ({
          sourceId: option.sourceId,
          label: option.label,
          priceDelta: option.priceDelta,
          menuOrder: option.menuOrder ?? 0,
        })),
    )
    if (!options.length) continue

    const declaredMax = isSafeInt(raw.maxSelections) && raw.maxSelections > 0 ? raw.maxSelections : options.length
    const max = Math.min(declaredMax, MAX_MENU_SELECTIONS, options.length)
    if (max < 1) continue
    const declaredMin = isSafeInt(raw.minSelections) && raw.minSelections > 0 ? raw.minSelections : 0
    const min = Math.min(declaredMin, max)

    groups.push({
      sourceId: raw.sourceId,
      label: raw.label,
      min,
      max,
      required: min > 0,
      menuOrder: raw.menuOrder ?? 0,
      options,
    })
  }
  return menuSort(groups)
}

/**
 * Validate one line's modifier choices and return the signed delta.
 * Fail-closed on anything unknown, duplicated or out of bounds — the same rule the
 * checkout resolver applies, so the cart and the order agree on the price.
 */
export const resolveModifiers = (groups, input) => {
  if (input !== undefined && input !== null && !Array.isArray(input)) return { ok: false }
  const choices = Array.isArray(input) ? input : []
  if (choices.length > 50) return { ok: false }

  const selected = new Map()
  for (const choice of choices) {
    if (!choice || typeof choice !== 'object') return { ok: false }
    if (typeof choice.groupId !== 'string' || !Array.isArray(choice.optionIds)) return { ok: false }
    if (selected.has(choice.groupId)) return { ok: false }
    if (!choice.optionIds.every((id) => typeof id === 'string')) return { ok: false }
    if (new Set(choice.optionIds).size !== choice.optionIds.length) return { ok: false }
    selected.set(choice.groupId, choice.optionIds)
  }

  let priceDelta = 0
  const snapshots = []
  const known = new Set()

  for (const group of groups) {
    known.add(group.sourceId)
    const optionIds = selected.get(group.sourceId) ?? []
    selected.delete(group.sourceId)
    if (optionIds.length < group.min || optionIds.length > group.max) return { ok: false }

    for (const optionId of optionIds) {
      const option = group.options.find((candidate) => candidate.sourceId === optionId)
      if (!option) return { ok: false }
      priceDelta += option.priceDelta
      if (!isSafeInt(priceDelta)) return { ok: false }
      snapshots.push({
        groupId: group.sourceId,
        groupLabel: group.label,
        optionId: option.sourceId,
        optionLabel: option.label,
        priceDelta: option.priceDelta,
      })
    }
  }

  if (selected.size) return { ok: false }
  return { ok: true, priceDelta, snapshots }
}

/** Active variations, with the stable `key` checkout expects. */
export const activeVariations = (product) =>
  (Array.isArray(product?.variations) ? product.variations : []).flatMap((variation) =>
    variation && variation.active !== false && typeof variation.key === 'string' && variation.key
      ? [
          {
            key: variation.key,
            label: variation.label || variation.key,
            price: isSafeInt(variation.price) ? variation.price : null,
            trackInventory: variation.trackInventory === true,
            inventory: isSafeInt(variation.inventory) ? variation.inventory : null,
            menuOrder: variation.menuOrder ?? 0,
          },
        ]
      : [],
  )

/** The unit price a line starts from: the chosen variation, else the product price. */
export const basePrice = (product, variationKey) => {
  if (variationKey) {
    const variation = activeVariations(product).find((candidate) => candidate.key === variationKey)
    if (!variation || !isSafeInt(variation.price)) return null
    return variation.price
  }
  return isSafeInt(product?.price) ? product.price : null
}

/** Sold out / unavailable for the whole product incl. a chosen variation. */
export const availabilityFor = (product, variationKey) => {
  const productState = menuAvailability(product)
  if (productState !== 'available') return productState
  if (!variationKey) return 'available'
  const variation = activeVariations(product).find((candidate) => candidate.key === variationKey)
  if (!variation) return 'unavailable'
  if (variation.trackInventory) {
    if (!isSafeInt(variation.inventory)) return 'unavailable'
    if (variation.inventory === 0) return 'sold_out'
  }
  return productState
}

/**
 * The printed menu: POS category order, then item `menuOrder`, then stable source id.
 * Items that carry no café category fall into one trailing section.
 */
export const groupMenu = (products, categories, { otherLabel = 'Other' } = {}) => {
  const ordered = menuSort(categories)
  const orderedProducts = menuSort(products)
  const known = new Set(ordered.map((category) => category.id))
  const sections = ordered
    .map((category) => ({
      ...category,
      products: orderedProducts.filter((product) => product.categoryIds.includes(category.id)),
    }))
    .filter((section) => section.products.length)

  const other = orderedProducts.filter((product) => !product.categoryIds.some((id) => known.has(id)))
  if (other.length) {
    sections.push({ id: 'other', name: otherLabel, description: null, menuOrder: Number.MAX_SAFE_INTEGER, sourceId: '~other', products: other })
  }
  return sections
}

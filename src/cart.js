/**
 * Server-side pricing for the draft basket.
 *
 * The cart lives in the browser only (a basket that survived a reload on a table's
 * shared phone would order somebody else's drink), but no arithmetic that a buyer sees
 * happens there. Every change is priced here from freshly read CMS products: unit
 * price, signed add-on deltas, availability and line totals — formatted with the one
 * money helper. `POST /api/checkout` still recalculates everything again.
 */
import { formatPrice, toLocaleDigits } from './runtime.js'
import { availabilityFor, basePrice, resolveModifiers, sanitizeModifierGroups } from './cafe.js'

const MAX_LINES = 50
const MAX_QUANTITY = 99

const refuse = (status, code, message) => ({ ok: false, status, code, message })

/**
 * @returns {Promise<
 *   {ok:false,status:number,code:string,message:string} |
 *   {ok:true,currency:string,locale:string,lines:object[],subtotal:number,total:number}
 * >}
 */
export const priceCart = async ({ client, ctx, lines }) => {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > MAX_LINES) {
    return refuse(400, 'invalid_cart', 'سبد سفارش معتبر نیست.')
  }

  const parsed = []
  for (const raw of lines) {
    if (!raw || typeof raw !== 'object') return refuse(400, 'invalid_line', 'سبد سفارش معتبر نیست.')
    const product = typeof raw.product === 'string' ? raw.product.trim() : ''
    const quantity = Number(raw.quantity ?? 1)
    if (!product) return refuse(400, 'invalid_line', 'سبد سفارش معتبر نیست.')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      return refuse(400, 'invalid_quantity', 'تعداد انتخاب‌شده مجاز نیست.')
    }
    if (raw.variation !== undefined && typeof raw.variation !== 'string') {
      return refuse(400, 'invalid_variation', 'گزینهٔ انتخاب‌شده معتبر نیست.')
    }
    if (raw.modifiers !== undefined && !Array.isArray(raw.modifiers)) {
      return refuse(400, 'invalid_modifiers', 'افزودنی‌های انتخاب‌شده معتبر نیستند.')
    }
    parsed.push({
      key: typeof raw.key === 'string' ? raw.key : null,
      product,
      quantity,
      variation: typeof raw.variation === 'string' ? raw.variation.trim() : '',
      modifiers: raw.modifiers ?? [],
    })
  }

  const ids = [...new Set(parsed.map((line) => line.product))]
  const products = await client.listProducts({ locale: ctx.locale, cafe: false, ids, limit: ids.length, fresh: true })
  const index = new Map(products.map((product) => [String(product.id), product]))

  const priced = []
  let subtotal = 0

  for (const line of parsed) {
    const product = index.get(line.product)
    if (!product) return refuse(409, 'product_unavailable', 'یکی از اقلام سفارش در دسترس نیست.')

    const availability = availabilityFor(product, line.variation)
    if (availability !== 'available') {
      return refuse(
        409,
        availability,
        availability === 'sold_out' ? `«${product.title}» تمام شده است.` : `«${product.title}» در دسترس نیست.`,
      )
    }

    const base = basePrice(product, line.variation)
    if (base === null) return refuse(409, 'product_unavailable', `قیمت «${product.title}» در دسترس نیست.`)

    const groups = product.menuSourceSystem ? sanitizeModifierGroups(product.modifierGroups) : []
    const modifiers = resolveModifiers(groups, line.modifiers)
    if (!modifiers.ok) {
      return refuse(400, 'invalid_modifiers', 'افزودنی‌های انتخاب‌شده برای این قلم مجاز نیستند.')
    }

    const unitPrice = base + modifiers.priceDelta
    const total = unitPrice * line.quantity
    subtotal += total

    priced.push({
      key: line.key,
      product: line.product,
      title: product.title ?? '',
      quantity: line.quantity,
      variation: line.variation,
      basePrice: base,
      unitPrice,
      total,
      modifiers: modifiers.snapshots,
      groups,
    })
  }

  if (!Number.isSafeInteger(subtotal)) return refuse(400, 'invalid_cart', 'سبد سفارش معتبر نیست.')

  return { ok: true, currency: ctx.site.store.currency, locale: ctx.locale, lines: priced, subtotal, total: subtotal }
}

/** The JSON the cart island renders. Prices are strings formatted by the runtime. */
export const estimatePayload = (priced) => ({
  ok: true,
  currency: priced.currency,
  count: priced.lines.reduce((sum, line) => sum + line.quantity, 0),
  countLabel: toLocaleDigits(String(priced.lines.reduce((sum, line) => sum + line.quantity, 0)), priced.locale),
  subtotal: priced.subtotal,
  total: priced.total,
  totalLabel: formatPrice(priced.total, priced.currency, priced.locale),
  lines: priced.lines.map((line) => ({
    key: line.key,
    product: line.product,
    quantity: line.quantity,
    quantityLabel: toLocaleDigits(String(line.quantity), priced.locale),
    unitPrice: line.unitPrice,
    unitLabel: formatPrice(line.unitPrice, priced.currency, priced.locale),
    total: line.total,
    totalLabel: formatPrice(line.total, priced.currency, priced.locale),
    modifiers: line.modifiers.map((modifier) => ({
      groupLabel: modifier.groupLabel,
      optionLabel: modifier.optionLabel,
      priceDelta: modifier.priceDelta,
      deltaLabel: modifier.priceDelta === 0 ? '' : formatPrice(modifier.priceDelta, priced.currency, priced.locale),
    })),
  })),
})

/**
 * The request body the CMS receives.
 *
 * The table token never enters the HTML or the browser bundle, so it is injected here
 * from the HttpOnly cookie set when a table QR was opened. `takeaway` must not carry
 * one at all (the CMS refuses that combination).
 */
export const normalizeCheckoutBody = ({ rawBody, tableToken }) => {
  if (!rawBody?.length) return { body: rawBody, json: null }
  let json
  try {
    json = JSON.parse(rawBody.toString('utf8'))
  } catch {
    return { body: rawBody, json: null }
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { body: rawBody, json }

  if (json.serviceMode === 'takeaway') {
    delete json.tableToken
  } else if (json.serviceMode === 'dine_in' && !json.tableToken && tableToken) {
    json.tableToken = tableToken
  }

  return { body: Buffer.from(JSON.stringify(json)), json }
}

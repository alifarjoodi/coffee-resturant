/*
 * The cart island.
 *
 * Client-side rules kept deliberately small: collect a draft basket, ask the theme's
 * own `/api/cart/estimate` for the server-formatted totals, and submit product ids and
 * option ids to the CMS. No price is ever multiplied in the browser.
 */
import { toLocaleDigits } from '/vendor/eshobe-site-runtime/dist/digits.js'

const data = JSON.parse(document.getElementById('theme-data')?.textContent || '{}')
const t = data.strings || {}
const products = new Map((data.products || []).map((product) => [String(product.id), product]))

const state = {
  lines: [],
  estimate: null,
  checkoutRequestId: null,
  fingerprint: '',
  estimateToken: 0,
  busy: false,
  serviceMode: data.hasTableToken ? 'dine_in' : 'takeaway',
  paymentChoice: 'counter',
}

const el = (id) => document.getElementById(id)
const cartDrawer = el('cart-drawer')
const cartBody = el('cart-body')
const cartCount = el('cart-count')
const checkoutForm = el('checkout-form')
const checkoutStatus = el('checkout-status')
const cartStatus = el('cart-status')
const sheet = el('product-sheet')
const sheetTitle = el('sheet-title')
const sheetBody = el('sheet-body')
const sheetStatus = el('sheet-status')
const serviceChoice = el('service-choice')
const serviceOptions = el('service-options')
const paymentChoice = el('payment-choice')
const paymentOptions = el('payment-options')

const escape = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

const randomId = () => {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const lineFingerprint = (lines) =>
  JSON.stringify(
    lines.map((line) => ({
      product: line.product,
      quantity: line.quantity,
      variation: line.variation || '',
      modifiers: [...(line.modifiers || [])]
        .map((modifier) => ({ groupId: modifier.groupId, optionIds: [...modifier.optionIds].sort() }))
        .sort((a, b) => a.groupId.localeCompare(b.groupId)),
    })),
  )

const setStatus = (node, message) => {
  if (node) node.textContent = message || ''
}

const openDrawer = () => {
  cartDrawer.hidden = false
  document.body.style.overflow = 'hidden'
  cartDrawer.querySelector('.drawer__panel')?.focus()
  renderCart()
}

const closeDrawer = () => {
  cartDrawer.hidden = true
  document.body.style.overflow = ''
}

const openSheet = (productId) => {
  const view = products.get(String(productId))
  if (!view) return
  const mode = view.usesCart ? 'cart' : 'buy'
  sheet.dataset.mode = mode
  sheet.dataset.product = view.id
  sheetTitle.textContent = view.title
  setStatus(sheetStatus, '')
  sheetBody.innerHTML = mode === 'cart' ? cartSheet(view) : buySheet(view)
  sheet.hidden = false
  document.body.style.overflow = 'hidden'
  sheet.querySelector('.sheet__panel')?.focus()
  bindSheet(view, mode)
}

const closeSheet = () => {
  sheet.hidden = true
  sheetBody.innerHTML = ''
  if (cartDrawer.hidden) document.body.style.overflow = ''
}

/* ------------------------------------------------------------------ sheet */

const cartSheet = (view) => {
  const variations =
    view.variations.length > 1 || view.productType === 'variable'
      ? `<fieldset class="choice"><legend>${escape(t.variation)}</legend><div class="choice__options">${view.variations
          .map(
            (variation, index) =>
              `<label><input type="radio" name="variation" value="${escape(variation.key)}"${
                index === 0 ? ' checked' : ''
              }${variation.purchasable ? '' : ' disabled'}> ${escape(variation.label)}${
                variation.priceLabel ? ` — ${escape(variation.priceLabel)}` : ''
              }</label>`,
          )
          .join('')}</div></fieldset>`
      : ''

  const groups = view.modifiers
    .map((group) => {
      const required = group.required
      const single = group.max === 1
      return `<fieldset class="modifier-group" data-group="${escape(group.id)}" data-min="${group.min}" data-max="${group.max}">
        <legend>${escape(group.label)}
          <span class="modifier-group__meta">${escape(
            required ? `${t.requiredChoice} (${group.min}–${group.max})` : `${t.optionalChoice} (${group.min}–${group.max})`,
          )}</span>
        </legend>
        ${group.options
          .map(
            (option) =>
              `<label class="modifier-option"><span><input type="${single ? 'radio' : 'checkbox'}" name="group-${escape(
                group.id,
              )}" value="${escape(option.id)}"> ${escape(option.label)}</span>${
                option.deltaLabel ? `<em>${escape(option.deltaLabel)}</em>` : ''
              }</label>`,
          )
          .join('')}
      </fieldset>`
    })
    .join('')

  return `${groups}${variations}
    <div class="stepper" data-stepper>
      <button type="button" data-step="-1" aria-label="−">−</button>
      <span data-quantity>${toLocaleDigits('1', data.locale)}</span>
      <button type="button" data-step="1" aria-label="+">+</button>
    </div>
    <div class="sheet__actions">
      <button type="button" class="button button--primary" data-add>${escape(t.addToOrder)}</button>
    </div>`
}

const buySheet = (view) => {
  const variations =
    view.variations.length && view.productType === 'variable'
      ? `<label class="field"><span>${escape(t.variation)}</span><select name="variation">${view.variations
          .map(
            (variation, index) =>
              `<option value="${escape(variation.key)}"${index === 0 ? ' selected' : ''}>${escape(variation.label)}${
                variation.priceLabel ? ` — ${escape(variation.priceLabel)}` : ''
              }</option>`,
          )
          .join('')}</select></label>`
      : ''

  return `<p class="muted">${escape(view.priceLabel)}</p>
    ${variations}
    <label class="field"><span>${escape(t.name)}</span><input name="name" autocomplete="name" required maxlength="200"></label>
    <label class="field"><span>${escape(t.phone)}</span><input name="phone" inputmode="tel" autocomplete="tel" dir="ltr" required placeholder="09xxxxxxxxx" maxlength="20"></label>
    <label class="field"><span>${escape(t.quantity)}</span><input name="quantity" type="number" min="1" max="99" value="1" inputmode="numeric"></label>
    <label class="field"><span>${escape(t.coupon)}</span><input name="couponCode" autocomplete="off" maxlength="40"></label>
    <div class="sheet__actions">
      <button type="button" class="button button--primary" data-buy>${escape(t.buy)}</button>
    </div>`
}

const selectedVariation = () => sheetBody.querySelector('input[name="variation"]:checked')?.value || undefined

const selectedModifiers = () =>
  [...sheetBody.querySelectorAll('.modifier-group')].flatMap((group) => {
    const optionIds = [...group.querySelectorAll('input:checked')].map((input) => input.value)
    return optionIds.length ? [{ groupId: group.dataset.group, optionIds }] : []
  })

const groupInvalid = () => {
  for (const group of sheetBody.querySelectorAll('.modifier-group')) {
    const count = group.querySelectorAll('input:checked').length
    const min = Number(group.dataset.min || 0)
    const max = Number(group.dataset.max || 99)
    if (count < min || count > max) return true
  }
  return false
}

const bindSheet = (view, mode) => {
  let quantity = 1
  const quantityLabel = sheetBody.querySelector('[data-quantity]')

  sheetBody.querySelectorAll('[data-step]').forEach((button) => {
    button.addEventListener('click', () => {
      quantity = Math.min(99, Math.max(1, quantity + Number(button.dataset.step)))
      if (quantityLabel) quantityLabel.textContent = toLocaleDigits(String(quantity), data.locale)
    })
  })

  // A single-choice group behaves like radios even if the CMS declared max 1.
  sheetBody.querySelectorAll('.modifier-group').forEach((group) => {
    group.addEventListener('change', (event) => {
      const max = Number(group.dataset.max || 99)
      if (max > 1) {
        const checked = group.querySelectorAll('input:checked')
        if (checked.length > max) event.target.checked = false
      }
      setStatus(sheetStatus, '')
    })
  })

  if (mode === 'cart') {
    sheetBody.querySelector('[data-add]')?.addEventListener('click', () => {
      if (groupInvalid()) {
        setStatus(sheetStatus, t.invalidSelection)
        return
      }
      const variation = selectedVariation()
      if (view.variations.length && view.productType === 'variable' && !variation) {
        setStatus(sheetStatus, t.invalidSelection)
        return
      }
      addLine(view, { quantity, variation, modifiers: selectedModifiers() })
      closeSheet()
      openDrawer()
    })
  } else {
    sheetBody.querySelector('[data-buy]')?.addEventListener('click', () => buyProduct(view))
  }
}

/* ------------------------------------------------------------------ cart */

const mergeLine = (view, incoming) => {
  const signature = JSON.stringify({ variation: incoming.variation || '', modifiers: incoming.modifiers })
  const existing = state.lines.find(
    (line) => line.product === view.id && JSON.stringify({ variation: line.variation || '', modifiers: line.modifiers }) === signature,
  )
  if (existing) {
    existing.quantity = Math.min(99, existing.quantity + incoming.quantity)
    return
  }
  state.lines.push({
    key: randomId(),
    product: view.id,
    quantity: Math.min(99, incoming.quantity),
    variation: incoming.variation,
    modifiers: incoming.modifiers,
    view,
  })
}

const addLine = (view, incoming) => {
  if (state.lines.length >= 50) {
    // The CMS refuses a cart over 50 lines; refuse it here instead of at checkout.
    setStatus(cartStatus, t.tooManyLines)
    renderCart()
    return
  }
  mergeLine(view, incoming)
  refreshEstimate()
}

const modifierText = (line) => {
  if (!line.modifiers?.length) return []
  const labels = []
  for (const modifier of line.modifiers) {
    const group = line.view?.modifiers?.find((candidate) => candidate.id === modifier.groupId)
    for (const optionId of modifier.optionIds) {
      const option = group?.options?.find((candidate) => candidate.id === optionId)
      if (group && option) labels.push(`${group.label}: ${option.label}`)
    }
  }
  return labels
}

const lineTotal = (line) => {
  const priced = state.estimate?.lines?.find((candidate) => candidate.key === line.key)
  return priced ? { total: priced.totalLabel, unit: priced.unitLabel } : { total: '', unit: '' }
}

const renderCart = () => {
  if (cartCount) cartCount.textContent = state.estimate?.countLabel ?? toLocaleDigits('0', data.locale)
  if (!cartBody) return

  if (!state.lines.length) {
    cartBody.innerHTML = `<p class="empty">${escape(t.emptyCart)}</p>`
    checkoutForm.hidden = true
    return
  }

  const rows = state.lines
    .map((line) => {
      const totals = lineTotal(line)
      const variation = line.variation
        ? `<div class="cart-line__modifiers">${escape(
            line.view?.variations?.find((candidate) => candidate.key === line.variation)?.label || '',
          )}</div>`
        : ''
      const modifiers = modifierText(line)
      return `<div class="cart-line" data-key="${escape(line.key)}">
        <div class="cart-line__title">${escape(line.view?.title || '')}</div>
        <div class="cart-line__price">${escape(totals.total)}</div>
        ${variation}
        ${modifiers.length ? `<ul class="cart-line__modifiers">${modifiers.map((label) => `<li>${escape(label)}</li>`).join('')}</ul>` : ''}
        <div class="cart-line__controls">
          <div class="stepper">
            <button type="button" data-line-step="-1" aria-label="−">−</button>
            <span>${escape(toLocaleDigits(String(line.quantity), data.locale))}</span>
            <button type="button" data-line-step="1" aria-label="+">+</button>
          </div>
          <button type="button" class="link-button" data-line-remove>${escape(t.remove)}</button>
        </div>
      </div>`
    })
    .join('')

  cartBody.innerHTML = `${rows}<div class="cart-total"><span>${escape(t.total)}</span><span>${
    state.estimate?.totalLabel ?? ''
  }</span></div>`

  cartBody.querySelectorAll('.cart-line').forEach((node) => {
    const key = node.dataset.key
    node.querySelectorAll('[data-line-step]').forEach((button) => {
      button.addEventListener('click', () => {
        const line = state.lines.find((candidate) => candidate.key === key)
        if (!line) return
        line.quantity = Math.min(99, Math.max(1, line.quantity + Number(button.dataset.lineStep)))
        refreshEstimate()
      })
    })
    node.querySelector('[data-line-remove]')?.addEventListener('click', () => {
      state.lines = state.lines.filter((candidate) => candidate.key !== key)
      refreshEstimate()
    })
  })

  checkoutForm.hidden = false
  renderServiceOptions()
  renderPaymentOptions()
}

const renderServiceOptions = () => {
  if (!serviceChoice || !serviceOptions) return
  if (!data.hasTableToken) {
    state.serviceMode = 'takeaway'
    serviceChoice.hidden = true
    return
  }
  serviceChoice.hidden = false
  serviceOptions.innerHTML = [
    ['dine_in', t.dineIn],
    ['takeaway', t.takeaway],
  ]
    .map(
      ([value, label]) =>
        `<label><input type="radio" name="serviceMode" value="${value}"${
          state.serviceMode === value ? ' checked' : ''
        }> ${escape(label)}</label>`,
    )
    .join('')
}

const renderPaymentOptions = () => {
  if (!paymentChoice || !paymentOptions) return
  const methods = Array.isArray(data.paymentMethods) ? data.paymentMethods : []
  if (!methods.length) {
    state.paymentChoice = 'counter'
    paymentChoice.hidden = true
    return
  }
  paymentChoice.hidden = false
  paymentOptions.innerHTML = [
    ['counter', t.counter],
    ['online', t.online],
  ]
    .map(
      ([value, label]) =>
        `<label><input type="radio" name="paymentChoice" value="${value}"${
          state.paymentChoice === value ? ' checked' : ''
        }> ${escape(label)}</label>`,
    )
    .join('')
}

const refreshEstimate = async () => {
  if (!state.lines.length) {
    state.estimate = null
    state.fingerprint = ''
    state.checkoutRequestId = null
    setStatus(cartStatus, '')
    renderCart()
    return
  }

  const fingerprint = lineFingerprint(state.lines)
  if (fingerprint !== state.fingerprint) {
    state.fingerprint = fingerprint
    // A new basket needs a new id; the same basket keeps it, so a retry is a retry.
    state.checkoutRequestId = randomId()
  }

  const token = ++state.estimateToken
  try {
    const response = await fetch(data.estimateUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lines: state.lines.map((line) => ({
          key: line.key,
          product: line.product,
          quantity: line.quantity,
          ...(line.variation ? { variation: line.variation } : {}),
          ...(line.modifiers?.length ? { modifiers: line.modifiers } : {}),
        })),
      }),
    })
    const json = await response.json().catch(() => null)
    if (token !== state.estimateToken) return
    if (!response.ok || !json?.ok) {
      setStatus(cartStatus, json?.message || t.orderFailed)
      return
    }
    setStatus(cartStatus, '')
    state.estimate = json
    renderCart()
  } catch {
    setStatus(cartStatus, t.orderFailed)
  }
}

/* ------------------------------------------------------------------ checkout */

const submitOrder = async () => {
  if (state.busy) return
  if (!state.lines.length) {
    setStatus(checkoutStatus, t.cartEmptyError)
    return
  }

  const form = new FormData(checkoutForm)
  const name = String(form.get('name') || '').trim()
  const phone = String(form.get('phone') || '').trim()
  if (!name || !phone) {
    setStatus(checkoutStatus, t.missingFields)
    return
  }

  state.busy = true
  const submit = el('checkout-submit')
  if (submit) {
    submit.disabled = true
    submit.textContent = t.submitting
  }
  setStatus(checkoutStatus, '')

  const payload = {
    items: state.lines.map((line) => ({
      product: line.product,
      quantity: line.quantity,
      ...(line.variation ? { variation: line.variation } : {}),
      ...(line.modifiers?.length ? { modifiers: line.modifiers } : {}),
    })),
    name,
    phone,
    note: String(form.get('note') || '').trim(),
    checkoutRequestId: state.checkoutRequestId || randomId(),
    serviceMode: state.serviceMode,
    paymentChoice: state.paymentChoice,
    locale: data.locale,
  }

  try {
    const response = await fetch(data.checkoutUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const json = await response.json().catch(() => null)

    // A 200 with no receipt is exactly what the CMS honeypot returns; never call it success.
    if (!response.ok || !json?.ok) {
      setStatus(checkoutStatus, json?.message || t.orderFailed)
      return
    }
    if (json.redirectUrl) {
      window.location.assign(json.redirectUrl)
      return
    }
    if (json.confirmationUrl) {
      window.location.assign(json.confirmationUrl)
      return
    }
    setStatus(checkoutStatus, t.orderFailed)
  } catch {
    setStatus(checkoutStatus, t.orderFailed)
  } finally {
    state.busy = false
    if (submit) {
      submit.disabled = false
      submit.textContent = t.checkout
    }
  }
}

const buyProduct = async (view) => {
  const form = sheetBody
  const name = String(form.querySelector('input[name="name"]')?.value || '').trim()
  const phone = String(form.querySelector('input[name="phone"]')?.value || '').trim()
  const quantity = Number(form.querySelector('input[name="quantity"]')?.value || 1)
  const variation = form.querySelector('select[name="variation"]')?.value
  const couponCode = String(form.querySelector('input[name="couponCode"]')?.value || '').trim()

  if (!name || !phone) {
    setStatus(sheetStatus, t.missingFields)
    return
  }

  const button = form.querySelector('[data-buy]')
  if (button) button.disabled = true

  try {
    const response = await fetch(data.checkoutUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        product: view.id,
        quantity: Number.isInteger(quantity) && quantity > 0 ? quantity : 1,
        ...(variation ? { variation } : {}),
        ...(couponCode ? { couponCode } : {}),
        name,
        phone,
        locale: data.locale,
      }),
    })
    const json = await response.json().catch(() => null)
    if (!response.ok || !json?.ok) {
      setStatus(sheetStatus, json?.message || t.orderFailed)
      return
    }
    if (json.redirectUrl) return window.location.assign(json.redirectUrl)
    if (json.confirmationUrl) return window.location.assign(json.confirmationUrl)
    setStatus(sheetStatus, t.orderFailed)
  } catch {
    setStatus(sheetStatus, t.orderFailed)
  } finally {
    if (button) button.disabled = false
  }
}

/* ------------------------------------------------------------------ wiring */

document.querySelectorAll('[data-order]').forEach((button) => {
  button.addEventListener('click', () => openSheet(button.dataset.order))
})

el('cart-button')?.addEventListener('click', openDrawer)
document.querySelectorAll('[data-close-drawer]').forEach((node) => node.addEventListener('click', closeDrawer))
document.querySelectorAll('[data-close-sheet]').forEach((node) => node.addEventListener('click', closeSheet))

checkoutForm?.addEventListener('submit', (event) => {
  event.preventDefault()
  submitOrder()
})

checkoutForm?.addEventListener('change', (event) => {
  if (event.target.name === 'serviceMode') state.serviceMode = event.target.value
  if (event.target.name === 'paymentChoice') state.paymentChoice = event.target.value
})

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  if (!sheet.hidden) closeSheet()
  else if (!cartDrawer.hidden) closeDrawer()
})

renderCart()

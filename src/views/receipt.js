/**
 * The buyer's receipt (theme-cafe-menu.md §5).
 *
 * Two axes are rendered, never one: payment (`order.status`) *and* café fulfilment
 * (`order.cafe.fulfillment`). A rejected order is still `pending` on the payment axis,
 * so printing "awaiting payment" plus transfer instructions would invite a payment the
 * café already refused — and the rejection reason is the only part the guest can act on.
 */
import { formatDate, formatPrice, toLocaleDigits } from '../runtime.js'
import { escapeHtml as e } from '../http.js'
import { fulfillmentLabel } from '../i18n.js'

const paymentMessage = (status, t) =>
  ({
    paid: t.paymentPaid,
    cancelled: t.paymentCancelled,
    refunded: t.paymentRefunded,
    pending: t.paymentPending,
  })[status] ?? null

const row = (label, value) =>
  value === undefined || value === null || value === '' ? '' : `<div><dt>${e(label)}</dt><dd>${value}</dd></div>`

const lines = (order, currency, locale, t) => {
  const items = Array.isArray(order.items) ? order.items : []
  if (!items.length) {
    // Legacy row: one mirror line and no breakdown.
    return `<tr>
      <td>${e(order.productTitle ?? '')}</td>
      <td>${e(toLocaleDigits(String(order.quantity ?? 1), locale))}</td>
      <td>${e(formatPrice(order.unitPrice, currency, locale))}</td>
      <td>${e(formatPrice(order.total, currency, locale))}</td>
    </tr>`
  }

  return items
    .map((item) => {
      const modifiers = Array.isArray(item.modifiers) ? item.modifiers : []
      const modifierList = modifiers.length
        ? `<ul class="receipt-modifiers">${modifiers
            .map(
              (modifier) =>
                `<li>${e(modifier.groupLabel ?? '')}: ${e(modifier.optionLabel ?? '')}${
                  Number.isSafeInteger(modifier.priceDelta) && modifier.priceDelta !== 0
                    ? ` (${e(formatPrice(modifier.priceDelta, currency, locale))})`
                    : ''
                }</li>`,
            )
            .join('')}</ul>`
        : ''
      const title = `${e(item.productTitle ?? item.title ?? '')}${
        item.variationLabel ? ` <span class="muted">(${e(item.variationLabel)})</span>` : ''
      }`
      return `<tr>
        <td>${title}${modifierList}</td>
        <td>${e(toLocaleDigits(String(item.quantity ?? 1), locale))}</td>
        <td>${e(formatPrice(item.unitPrice, currency, locale))}</td>
        <td>${e(formatPrice(item.total ?? item.subtotal, currency, locale))}</td>
      </tr>`
    })
    .join('')
}

const totals = (order, currency, locale, t) => {
  const fees = (Array.isArray(order.fees) ? order.fees : []).reduce((sum, fee) => sum + (Number(fee.total) || 0), 0)
  return `<dl class="receipt-totals">
    ${row(t.subtotal, e(formatPrice(order.subtotal, currency, locale)))}
    ${order.discountTotal ? row(ctxDiscount(t), e(formatPrice(-order.discountTotal, currency, locale))) : ''}
    ${order.shippingTotal ? row('—', e(formatPrice(order.shippingTotal, currency, locale))) : ''}
    ${order.taxTotal ? row('—', e(formatPrice(order.taxTotal, currency, locale))) : ''}
    ${fees ? row('—', e(formatPrice(fees, currency, locale))) : ''}
    ${row(t.total, `<strong>${e(formatPrice(order.total, currency, locale))}</strong>`)}
  </dl>`
}

const ctxDiscount = (t) => (t.discount ?? 'تخفیف')

export const renderReceipt = ({ order, instructions, site, locale, t, demo }) => {
  const currency = order.currency || site.store.currency
  const cafe = order.cafe && typeof order.cafe === 'object' ? order.cafe : null
  const fulfillment = typeof cafe?.fulfillment === 'string' ? cafe.fulfillment : null
  const rejected = fulfillment === 'rejected' || fulfillment === 'cancelled'
  const serviceLabel =
    cafe?.serviceMode === 'dine_in'
      ? `${t.dineIn}${cafe.tableLabel ? ` — ${t.table} ${cafe.tableLabel}` : ''}`
      : cafe?.serviceMode === 'takeaway'
        ? t.takeaway
        : null
  const reason =
    fulfillment === 'rejected' && typeof cafe?.fulfillmentReason === 'string' && cafe.fulfillmentReason.trim()
      ? cafe.fulfillmentReason.trim()
      : null
  const status = String(order.status ?? 'pending')
  const statusLabel =
    status === 'paid' ? t.paymentPaid : status === 'cancelled' ? t.paymentCancelled : status === 'refunded' ? t.paymentRefunded : t.paymentPending
  const fulfillmentText = fulfillment ? fulfillmentLabel(fulfillment, t) : null
  const showInstructions = Boolean(instructions) && status === 'pending' && !rejected

  return `<section class="receipt">
  <header class="receipt__head">
    <p class="eyebrow">${e(t.receipt)}</p>
    <h1>${e(site.branding?.displayName || site.name)}</h1>
    <p class="receipt__reference" dir="ltr">${e(order.reference ?? order.id)}</p>
  </header>
  ${demo ? `<p class="banner banner--demo">${e(t.demoOrder)}</p>` : ''}
  <div class="receipt__status receipt__status--${e(status)}">
    <p><strong>${e(t.status)}:</strong> ${e(statusLabel)}</p>
    ${
      fulfillmentText
        ? `<p><strong>${e(t.fulfillment)}:</strong> ${e(fulfillmentText)}${
            reason ? ` — ${e(t.rejectionReason)} ${e(reason)}` : ''
          }</p>`
        : ''
    }
    ${rejected ? `<p class="receipt__warning">${e(t.paymentPending)} — ${e(fulfillmentText ?? '')}</p>` : ''}
  </div>
  <dl class="receipt__meta">
    ${row(t.date, e(formatDate(order.createdAt, locale)))}
    ${serviceLabel ? row(t.service, e(serviceLabel)) : ''}
    ${order.buyer?.name ? row(t.name, e(order.buyer.name)) : ''}
    ${order.buyer?.phone ? row(t.phone, `<span dir="ltr">${e(toLocaleDigits(order.buyer.phone, locale))}</span>`) : ''}
    ${order.buyer?.note ? row(t.note, e(order.buyer.note)) : ''}
  </dl>
  <table class="receipt__items">
    <thead><tr><th>${e(t.items)}</th><th>${e(t.quantity)}</th><th>${e(t.price ?? '')}</th><th>${e(t.total)}</th></tr></thead>
    <tbody>${lines(order, currency, locale, t)}</tbody>
  </table>
  ${totals(order, currency, locale, t)}
  ${
    showInstructions
      ? `<section class="receipt__instructions"><h2>${e(t.paymentInstructions)}</h2><p>${e(instructions)}</p></section>`
      : ''
  }
  <p class="receipt__note">${e(t.receiptNote)}</p>
</section>`
}

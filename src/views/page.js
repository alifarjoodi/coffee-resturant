/**
 * CMS page blocks (THEME_API.md §8).
 *
 * `productGrid` is resolved by the caller (it needs the CMS) and handed in through
 * `grids`; every other block here is static content. An unknown block logs and renders
 * nothing instead of executing whatever the editor saved.
 */
import { toLocaleDigits } from '../runtime.js'
import { mediaAlt, mediaUrl } from '../media.js'
import { escapeHtml as e } from '../http.js'
import { renderLexical } from '../lexical.js'

export const mediaBlockHtml = (fields, ctx) => {
  const url = mediaUrl(fields.media, ctx.site.media.origin, 'large')
  if (!url) return ''
  const alt = mediaAlt(fields.media, fields.caption || '')
  const aspect = fields.aspect && fields.aspect !== 'auto' ? ` style="aspect-ratio:${e(fields.aspect.replace('/', ' / '))}"` : ''
  return `<figure class="block-media block-media--${e(fields.size || 'content')}">
    <img src="${e(url)}" alt="${e(alt)}" loading="lazy" decoding="async"${aspect}>
    ${fields.caption ? `<figcaption>${e(fields.caption)}</figcaption>` : ''}
  </figure>`
}

const sectionHead = (block) =>
  block.heading || block.intro
    ? `<header class="block-head">${block.heading ? `<h2>${e(block.heading)}</h2>` : ''}${
        block.intro ? `<p>${e(block.intro)}</p>` : ''
      }</header>`
    : ''

const contentBlock = (block, ctx) => {
  const columns = Array.isArray(block.columns) ? block.columns : []
  if (!columns.length) return ''
  return `<section class="block block--content"><div class="columns">${columns
    .map((column) => {
      const size = column.size && column.size !== 'full' ? ` column--${e(column.size)}` : ''
      const link =
        column.enableLink && column.link
          ? `<a class="button button--ghost" href="${e(column.link.url || '#')}">${e(column.link.label || '')}</a>`
          : ''
      return `<div class="column${size}">${renderLexical(column.richText, ctx)}${link}</div>`
    })
    .join('')}</div></section>`
}

const ctaBlock = (block) => {
  const links = (Array.isArray(block.links) ? block.links : [])
    .map((item) => {
      const link = item.link ?? item
      if (!link?.url || !link?.label) return ''
      const outline = link.appearance === 'outline' ? ' button--ghost' : ''
      return `<a class="button button--primary${outline}" href="${e(link.url)}">${e(link.label)}</a>`
    })
    .join('')
  return `<section class="block block--cta"><div class="prose">${renderLexical(block.richText)}</div><div class="cta-links">${links}</div></section>`
}

const featuresBlock = (block) => {
  const items = Array.isArray(block.items) ? block.items : []
  if (!items.length) return ''
  return `<section class="block block--features">${sectionHead(block)}<div class="cards cards--${e(block.columns || '3')}">${items
    .map(
      (item) =>
        `<article class="card"><h3>${e(item.title)}</h3>${item.description ? `<p>${e(item.description)}</p>` : ''}</article>`,
    )
    .join('')}</div></section>`
}

const testimonialsBlock = (block) => {
  const items = Array.isArray(block.items) ? block.items : []
  if (!items.length) return ''
  return `<section class="block block--testimonials">${sectionHead(block)}<div class="cards cards--${e(block.columns || '3')}">${items
    .map(
      (item) =>
        `<figure class="card"><blockquote>${e(item.quote)}</blockquote>${
          item.author ? `<figcaption>${e(item.author)}${item.role ? ` — ${e(item.role)}` : ''}</figcaption>` : ''
        }</figure>`,
    )
    .join('')}</div></section>`
}

const faqBlock = (block) => {
  const items = Array.isArray(block.items) ? block.items : []
  if (!items.length) return ''
  return `<section class="block block--faq">${sectionHead(block)}${items
    .map(
      (item) =>
        `<details class="faq-item"><summary>${e(item.question)}</summary><p>${e(item.answer)}</p></details>`,
    )
    .join('')}</section>`
}

const contactBlock = (block, ctx) => {
  const phones = (Array.isArray(block.phones) ? block.phones : [])
    .map((phone) => `<a href="tel:${e(String(phone).replace(/[^\d+]/g, ''))}" dir="ltr">${e(toLocaleDigits(String(phone), ctx.locale))}</a>`)
    .join(' · ')
  const rows = [
    block.address ? `<p>${e(block.address)}</p>` : '',
    phones ? `<p>${phones}</p>` : '',
    block.email ? `<p><a href="mailto:${e(block.email)}" dir="ltr">${e(block.email)}</a></p>` : '',
    block.hours ? `<p>${e(block.hours)}</p>` : '',
  ].filter(Boolean)
  if (!rows.length) return ''
  return `<section class="block block--contact">${sectionHead(block)}<div class="contact-body">${rows.join('')}</div></section>`
}

const galleryBlock = (block, ctx) => {
  const images = (Array.isArray(block.images) ? block.images : [])
    .map((image) => {
      const url = mediaUrl(image, ctx.site.media.origin, 'medium')
      if (!url) return ''
      return `<img src="${e(url)}" alt="${e(mediaAlt(image))}" loading="lazy" decoding="async">`
    })
    .join('')
  if (!images) return ''
  return `<section class="block block--gallery">${sectionHead(block)}<div class="gallery gallery--${e(block.columns || '3')}">${images}</div></section>`
}

const archiveBlock = (block, ctx) => {
  const posts = ctx.archivePosts ?? []
  if (!posts.length) return ''
  return `<section class="block block--archive">${sectionHead(block)}<div class="post-list">${posts
    .map(
      (post) =>
        `<article class="post-card"><h3><a href="${e(post.href)}">${e(post.title)}</a></h3>${
          post.excerpt ? `<p>${e(post.excerpt)}</p>` : ''
        }${post.dateLabel ? `<time>${e(post.dateLabel)}</time>` : ''}</article>`,
    )
    .join('')}</div></section>`
}

const BLOCKS = {
  content: contentBlock,
  mediaBlock: (block, ctx) => `<section class="block">${mediaBlockHtml(block, ctx)}</section>`,
  cta: ctaBlock,
  features: featuresBlock,
  testimonials: testimonialsBlock,
  faq: faqBlock,
  contact: contactBlock,
  gallery: galleryBlock,
  archive: archiveBlock,
}

/**
 * @param {Array<object>} blocks
 * @param {object} ctx
 * @param {Map<string, string>} grids  block id → pre-rendered `productGrid` HTML
 */
export const renderBlocks = (blocks, ctx, grids = new Map()) => {
  // Rich text inside a `content` column may embed a media block.
  const context = ctx.renderMediaBlock ? ctx : { ...ctx, renderMediaBlock: (fields) => mediaBlockHtml(fields, ctx) }
  const html = (Array.isArray(blocks) ? blocks : [])
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      if (block.blockType === 'productGrid') return grids.get(String(block.id)) ?? ''
      const renderer = BLOCKS[block.blockType]
      if (!renderer) {
        console.warn(JSON.stringify({ event: 'unknown_block', blockType: block.blockType ?? null }))
        return ''
      }
      return renderer(block, context)
    })
    .join('')

  return html ? `<div class="blocks">${html}</div>` : ''
}


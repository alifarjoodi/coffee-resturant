/**
 * A deliberately small Lexical renderer for `content`/`posts`/`cta` rich text.
 *
 * Only known node types are rendered; anything else is skipped rather than passed
 * through as HTML. Link URLs are limited to http(s), mailto and site-relative paths.
 */
import { escapeHtml as e } from './http.js'

const safeHref = (value) => {
  const url = typeof value === 'string' ? value.trim() : ''
  if (!url) return null
  if (/^(https?:\/\/|mailto:|\/)/i.test(url)) return url
  return null
}

const TEXT_FORMATS = [
  [1, 'strong'],
  [2, 'em'],
  [8, 'u'],
  [16, 'code'],
]

const renderText = (node) => {
  let html = e(node.text ?? '')
  if (!html) return ''
  const format = Number(node.format ?? 0)
  for (const [bit, tag] of TEXT_FORMATS) {
    if (format & bit) html = `<${tag}>${html}</${tag}>`
  }
  return html
}

const renderChildren = (node, ctx) =>
  (Array.isArray(node?.children) ? node.children : []).map((child) => renderNode(child, ctx)).join('')

const renderNode = (node, ctx) => {
  if (!node || typeof node !== 'object') return ''

  switch (node.type) {
    case 'text':
      return renderText(node)
    case 'linebreak':
      return '<br>'
    case 'paragraph': {
      const inner = renderChildren(node, ctx)
      const dir = node.direction ? ` dir="${e(node.direction)}"` : ''
      return inner ? `<p${dir}>${inner}</p>` : '<p></p>'
    }
    case 'heading': {
      const tag = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(node.tag) ? node.tag : 'h2'
      return `<${tag}>${renderChildren(node, ctx)}</${tag}>`
    }
    case 'quote':
      return `<blockquote>${renderChildren(node, ctx)}</blockquote>`
    case 'list': {
      const tag = node.listType === 'number' ? 'ol' : 'ul'
      return `<${tag}>${renderChildren(node, ctx)}</${tag}>`
    }
    case 'listitem':
      return `<li>${renderChildren(node, ctx)}</li>`
    case 'link':
    case 'autolink': {
      const href = safeHref(node.fields?.url ?? node.url)
      if (!href) return renderChildren(node, ctx)
      const newTab = node.fields?.newTab ? ' target="_blank" rel="noopener noreferrer"' : ''
      return `<a href="${e(href)}"${newTab}>${renderChildren(node, ctx)}</a>`
    }
    case 'horizontalrule':
      return '<hr>'
    case 'block': {
      const blockType = node.fields?.blockType
      if (blockType === 'mediaBlock' && node.fields?.media) {
        return ctx.renderMediaBlock ? ctx.renderMediaBlock(node.fields) : ''
      }
      return ''
    }
    case 'root':
      return renderChildren(node, ctx)
    default:
      return renderChildren(node, ctx)
  }
}

export const renderLexical = (data, ctx = {}) => {
  const root = data?.root ?? data
  if (!root || typeof root !== 'object') return ''
  return `<div class="prose">${renderNode(root, ctx)}</div>`
}

/** Plain-text extraction (meta descriptions, summaries). */
export const lexicalText = (data) => {
  const parts = []
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (typeof node.text === 'string') parts.push(node.text)
    if (Array.isArray(node.children)) node.children.forEach(walk)
  }
  walk(data?.root ?? data)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

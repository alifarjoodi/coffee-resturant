/**
 * CMS reads for a deployed theme (THEME_API.md §3, §5, §6).
 *
 * Rules this file exists to keep:
 *  - tenant comes from the site API key (`Authorization: Bearer …`), never from a
 *    query param or a body field;
 *  - `Host` is never rewritten to the customer domain — a proxied deployment would
 *    route the request back into this container (THEME_API.md §3);
 *  - a site key can read drafts, so every versioned read states
 *    `where[_status][equals]=published` itself;
 *  - prices stay integer minor units; only the view layer formats them.
 */
import { ReadCache } from './cache.js'
import { isCurrencyCode } from './runtime.js'

export class CmsError extends Error {
  constructor(message, status = 503) {
    super(message)
    this.name = 'CmsError'
    this.status = status
  }
}

export const buildQuery = (query = {}) => {
  const params = new URLSearchParams()
  const add = (key, value) => {
    if (value === undefined || value === null || value === '') return
    if (Array.isArray(value)) {
      // `where[and]=[…]` must become `where[and][0][…]`, not "[object Object]".
      if (value.every((item) => item === null || typeof item !== 'object')) params.append(key, value.join(','))
      else value.forEach((item, index) => add(`${key}[${index}]`, item))
      return
    }
    if (typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) add(`${key}[${k}]`, v)
      return
    }
    params.append(key, String(value))
  }
  for (const [key, value] of Object.entries(query)) add(key, value)
  return params.toString()
}

const docs = (payload) => (Array.isArray(payload?.docs) ? payload.docs : [])

export class CmsClient {
  constructor(config, { fetchImpl = globalThis.fetch } = {}) {
    this.config = config
    this.fetch = fetchImpl
    this.cache = new ReadCache(config.cacheTtlSeconds)
  }

  async request(path, { ttlSeconds } = {}) {
    return this.cache.get(
      path,
      async () => {
        let response
        try {
          response = await this.fetch(`${this.config.cmsUrl}${path}`, {
            headers: {
              Authorization: `Bearer ${this.config.apiKey}`,
              Accept: 'application/json',
            },
            redirect: 'manual',
            signal: AbortSignal.timeout(8000),
          })
        } catch (error) {
          throw new CmsError(`CMS request failed: ${error.message}`, 503)
        }

        if (!response.ok) {
          throw new CmsError(`CMS responded ${response.status} for ${path}`, response.status === 404 ? 404 : 503)
        }

        try {
          return await response.json()
        } catch {
          throw new CmsError('CMS returned a non-JSON response', 503)
        }
      },
      { ttlSeconds },
    )
  }

  /** `GET /api/site` — the one call before first paint. */
  async getSite() {
    const site = await this.request('/api/site', { ttlSeconds: 30 })
    if (site?.contractVersion !== 1) {
      throw new CmsError('Unsupported CMS contract; this theme implements contractVersion 1.', 502)
    }
    if (!this.config.siteId || String(site.id) !== String(this.config.siteId)) {
      throw new CmsError('The site key does not match ESHOBE_SITE_ID.', 502)
    }
    if (!Array.isArray(site.availableLocales) || !site.availableLocales.length) {
      throw new CmsError('The CMS returned no available locales.', 502)
    }
    if (!site.availableLocales.includes(site.defaultLocale)) {
      throw new CmsError('The CMS default locale is not in availableLocales.', 502)
    }
    if (!isCurrencyCode(site.store?.currency)) {
      throw new CmsError('The CMS returned an unsupported store currency.', 502)
    }
    if (!site.media?.origin) throw new CmsError('The CMS descriptor is missing media.origin.', 502)
    return site
  }

  async getPage({ slug, locale }) {
    const query = buildQuery({
      locale,
      depth: 2,
      limit: 1,
      where: { and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }] },
    })
    return docs(await this.request(`/api/pages?${query}`))[0] ?? null
  }

  async getPageById({ id, locale }) {
    const query = buildQuery({
      locale,
      depth: 2,
      limit: 1,
      where: { and: [{ id: { equals: id } }, { _status: { equals: 'published' } }] },
    })
    return docs(await this.request(`/api/pages?${query}`))[0] ?? null
  }

  /**
   * Products for a `productGrid` block.
   *
   * Café mode asks for POS-managed rows (`menuSourceSystem`) because that is the
   * authoritative café menu; catalogue mode keeps the documented newest-first order.
   * `limit` is capped at 100 — the block's own ceiling — instead of silently
   * truncating a longer printed menu.
   */
  async listProducts({ locale, limit = 100, ids = null, cafe = false, fresh = false }) {
    const where = []
    if (ids?.length) {
      where.push({ or: ids.map((id) => ({ id: { equals: id } })) })
    }
    if (cafe) where.push({ menuSourceSystem: { equals: 'biza_miz' } })
    where.push({ _status: { equals: 'published' } })

    const query = buildQuery({
      locale,
      depth: 1,
      limit: Math.min(100, Math.max(1, Number(limit) || 12)),
      ...(ids?.length ? { pagination: 'false' } : {}),
      ...(cafe || ids?.length ? {} : { sort: '-createdAt' }),
      where: where.length === 1 ? where[0] : { and: where },
    })

    const payload = await this.request(`/api/products?${query}`, fresh ? { ttlSeconds: 5 } : {})
    return docs(payload)
  }

  async getProductBySlug({ slug, locale }) {
    const query = buildQuery({
      locale,
      depth: 1,
      limit: 1,
      where: { and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }] },
    })
    return docs(await this.request(`/api/products?${query}`))[0] ?? null
  }

  /** The reserved `cafe_menu_category` taxonomy for this site. */
  async getCafeTaxonomy(locale) {
    const query = buildQuery({
      locale,
      depth: 0,
      limit: 1,
      where: { key: { equals: 'cafe_menu_category' } },
    })
    return docs(await this.request(`/api/taxonomy-definitions?${query}`))[0] ?? null
  }

  async getCafeTerms({ taxonomyId, locale }) {
    if (!taxonomyId) return []
    const query = buildQuery({
      locale,
      depth: 0,
      limit: 1000,
      pagination: 'false',
      where: { taxonomy: { equals: taxonomyId } },
    })
    return docs(await this.request(`/api/taxonomy-terms?${query}`))
  }

  /** Published page slugs for `sitemap.xml`; `fallbackLocale=false` avoids 404 URLs. */
  async listPageSlugs({ locale }) {
    const query = buildQuery({
      locale,
      fallbackLocale: 'false',
      depth: 0,
      limit: 1000,
      pagination: 'false',
      select: { slug: true, updatedAt: true },
      where: { _status: { equals: 'published' } },
    })
    return docs(await this.request(`/api/pages?${query}`))
  }

  async listPostSlugs({ locale }) {
    const query = buildQuery({
      locale,
      fallbackLocale: 'false',
      depth: 0,
      limit: 1000,
      pagination: 'false',
      select: { slug: true, updatedAt: true },
      where: { _status: { equals: 'published' } },
    })
    return docs(await this.request(`/api/posts?${query}`))
  }

  async listPosts({ locale, limit = 12 }) {
    const query = buildQuery({
      locale,
      depth: 1,
      limit,
      sort: '-publishedAt',
      where: { _status: { equals: 'published' } },
    })
    return docs(await this.request(`/api/posts?${query}`))
  }

  async getPostBySlug({ slug, locale }) {
    const query = buildQuery({
      locale,
      depth: 1,
      limit: 1,
      where: { and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }] },
    })
    return docs(await this.request(`/api/posts?${query}`))[0] ?? null
  }

  async searchPosts({ term, locale }) {
    const query = buildQuery({
      locale,
      depth: 1,
      limit: 12,
      where: {
        and: [{ title: { like: term } }, { _status: { equals: 'published' } }],
      },
    })
    return docs(await this.request(`/api/posts?${query}`))
  }

  /** Header/footer singletons: the site's navigation, already tenant-scoped. */
  async getNavigation({ locale }) {
    const empty = { header: [], footer: [] }
    try {
      const [header, footer] = await Promise.all([
        this.request(`/api/header?${buildQuery({ locale, depth: 1 })}`).catch(() => null),
        this.request(`/api/footer?${buildQuery({ locale, depth: 1 })}`).catch(() => null),
      ])
      return {
        header: Array.isArray(header?.navItems) ? header.navItems : [],
        footer: Array.isArray(footer?.navItems) ? footer.navItems : [],
      }
    } catch {
      return empty
    }
  }

  /** The buyer's order — only ever called after the receipt signature verified. */
  async getOrder({ id, locale }) {
    const query = buildQuery({ locale, depth: 1 })
    return this.request(`/api/orders/${encodeURIComponent(id)}?${query}`, { ttlSeconds: 0 })
  }

  async getStore({ locale }) {
    const query = buildQuery({ locale, depth: 0, limit: 1 })
    return docs(await this.request(`/api/store?${query}`))[0] ?? null
  }

  async getRedirects({ locale }) {
    const query = buildQuery({ locale, depth: 1, limit: 200, pagination: 'false' })
    return docs(await this.request(`/api/redirects?${query}`))
  }

  invalidate(fragment = '') {
    return this.cache.invalidate(fragment)
  }

  siteId() {
    return this.config.siteId
  }
}


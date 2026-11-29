/**
 * Environment contract for a deployed Eshobe theme (THEME_API.md §17b).
 *
 * Three states matter:
 *  - `cms`   — `ESHOBE_CMS_URL` + `ESHOBE_API_KEY` + `ESHOBE_SITE_ID` are present;
 *              every page is rendered from the CMS.
 *  - `demo`  — `DEMO_MODE=true` and no credentials: the built-in sample café is
 *              rendered through the exact same code path. Writes are answered
 *              locally and marked as not registered, so no fake order can reach a CMS.
 *  - `setup` — neither: the server answers with the configuration checklist instead
 *              of inventing content.
 *
 * The tenant is never taken from a query param or a body field. Reads are scoped by
 * the site API key; visitor writes are proxied with the original `Host` header.
 */

const TRUE = /^(1|true|yes|on)$/i

const trimSlash = (value) => value.replace(/\/+$/, '')

const httpUrl = (value, name) => {
  if (!value) return null
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${name} must be an absolute URL, e.g. https://cms.example.com`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${name} must use http:// or https://`)
  }
  if (url.username || url.password) {
    throw new Error(`${name} must not contain credentials`)
  }
  return trimSlash(url.toString())
}

export const loadConfig = (env = process.env) => {
  const demo = TRUE.test(String(env.DEMO_MODE ?? ''))
  const cmsUrl = httpUrl((env.ESHOBE_CMS_URL ?? '').trim(), 'ESHOBE_CMS_URL')
  const apiKey = (env.ESHOBE_API_KEY ?? '').trim()
  const siteId = (env.ESHOBE_SITE_ID ?? '').trim()
  const port = Number(env.PORT ?? 3000)

  const config = {
    demo,
    cmsUrl,
    apiKey,
    siteId,
    siteDomain: (env.ESHOBE_SITE_DOMAIN ?? '').trim() || null,
    publicOrigin: httpUrl((env.ESHOBE_PUBLIC_ORIGIN ?? '').trim(), 'ESHOBE_PUBLIC_ORIGIN'),
    receiptSecret: (env.ESHOBE_RECEIPT_SECRET ?? '').trim() || null,
    revalidateSecret: (env.ESHOBE_REVALIDATE_SECRET ?? '').trim() || null,
    defaultLocale: (env.ESHOBE_DEFAULT_LOCALE ?? '').trim() || null,
    locales: (env.ESHOBE_LOCALES ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    currency: (env.ESHOBE_CURRENCY ?? '').trim() || null,
    siteType: (env.ESHOBE_SITE_TYPE ?? '').trim() || null,
    contractVersion: env.ESHOBE_CONTRACT_VERSION ? Number(env.ESHOBE_CONTRACT_VERSION) : null,
    cacheTtlSeconds: Math.max(0, Number(env.CACHE_TTL_SECONDS ?? 30) || 0),
    host: (env.HOST ?? '0.0.0.0').trim(),
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 3000,
  }

  const configured = Boolean(config.cmsUrl && config.apiKey && config.siteId)
  config.mode = demo ? 'demo' : configured ? 'cms' : 'setup'
  return config
}

/** The variables a deploy is missing, in the order the operator should fill them. */
export const missingConfig = (config) => {
  const missing = []
  if (!config.cmsUrl) missing.push('ESHOBE_CMS_URL')
  if (!config.apiKey) missing.push('ESHOBE_API_KEY')
  if (!config.siteId) missing.push('ESHOBE_SITE_ID')
  return missing
}

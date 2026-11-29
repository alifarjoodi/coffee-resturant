/**
 * Pages that must render without a site: the setup checklist, the holding page for a
 * suspended site, 404 and the CMS failure notice. They share the document shell so a
 * visitor never lands on a bare stack trace.
 */
import { dirFor, localeHref, themeCss } from '../runtime.js'
import { escapeHtml as e } from '../http.js'
import { localeStrings } from '../i18n.js'

const baseCss = `
  :root{--background:#ffffff;--foreground:#0a0a0a;--primary:#0f766e;--accent:#f59e0b;--radius:0.625rem;--line-height:1.8}
  body{margin:0;font-family:Vazirmatn,IRANSansX,Tahoma,system-ui,sans-serif;background:var(--background);color:var(--foreground);line-height:var(--line-height)}
  .notice{max-width:46rem;margin:12vh auto;padding:0 1.25rem}
  .notice h1{font-size:clamp(1.6rem,4vw,2.4rem);margin:0 0 .75rem}
  .notice p{color:color-mix(in srgb,var(--foreground) 78%,var(--background))}
  .notice ol{padding-inline-start:1.2rem}
  .notice code{background:color-mix(in srgb,var(--foreground) 8%,var(--background));padding:.15rem .4rem;border-radius:.35rem;direction:ltr;display:inline-block}
  .notice a{color:var(--primary)}
`

export const noticePage = ({ status = 200, site = null, locale = 'fa', title, body, demo = false }) => {
  const t = localeStrings(locale)
  const dir = dirFor(locale)
  const siteName = site?.branding?.displayName || site?.name || 'Eshobe'
  return {
    status,
    html: `<!doctype html>
<html lang="${e(locale)}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)} — ${e(siteName)}</title>
<meta name="robots" content="noindex">
${site ? `<style>${themeCss(site.theme)}</style>` : ''}
<style>${baseCss}</style>
</head>
<body>
${demo ? `<div style="padding:.6rem 1.25rem;background:var(--accent);color:#111;text-align:center">${e(t.demoBanner)}</div>` : ''}
<main class="notice">
  <h1>${e(title)}</h1>
  ${body}
</main>
</body>
</html>`,
  }
}

export const notFoundPage = ({ site, locale, demo, t = localeStrings(locale) }) =>
  noticePage({
    status: 404,
    site,
    locale,
    demo,
    title: t.notFound,
    body: `<p>${e(t.notFoundBody)}</p><p><a href="${e(localeHref('/', locale, site?.defaultLocale ?? locale))}">${e(t.backHome)}</a></p>`,
  })

export const errorPage = ({ site, locale, demo, message, t = localeStrings(locale) }) =>
  noticePage({
    status: 503,
    site,
    locale,
    demo,
    title: t.error,
    body: `<p>${e(t.errorBody)}</p>${message ? `<p><small>${e(message)}</small></p>` : ''}<p><a href="${e(localeHref('/', locale, site?.defaultLocale ?? locale))}">${e(t.backHome)}</a></p>`,
  })

export const holdingPage = ({ site, locale, t = localeStrings(locale) }) =>
  noticePage({
    status: 200,
    site,
    locale,
    title: site?.branding?.displayName || site?.name || '',
    body: `<p>${e(t.notFoundBody)}</p>`,
  })

export const setupPage = ({ locale = 'fa', missing = [], demoAllowed = true }) => {
  const t = localeStrings(locale)
  return noticePage({
    status: 200,
    locale,
    title: t.setupTitle,
    body: `<p>${e(t.setupBody)}</p>
      <ol>${missing.map((key) => `<li><code>${e(key)}</code></li>`).join('')}</ol>
      <p><code>ESHOBE_CMS_URL</code> <code>ESHOBE_API_KEY</code> <code>ESHOBE_SITE_ID</code></p>
      ${demoAllowed ? `<p>${e(t.demoMode)}</p>` : ''}`,
  })
}

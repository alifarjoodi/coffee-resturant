#!/usr/bin/env node
/**
 * Read-only connection check against a real CMS (theme-cafe-menu.md §8).
 *
 * It never writes an order and never prints the API key. Run it after the platform
 * injects `ESHOBE_*` variables:
 *
 *   npm run verify:cms
 */
import { loadConfig, missingConfig } from '../src/config.js'
import { CmsClient } from '../src/cms.js'
import { menuAvailability } from '../src/cafe.js'

const config = loadConfig()
const missing = missingConfig(config)
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(', ')}`)
  process.exit(2)
}
if (config.mode !== 'cms') {
  console.error(`DEMO_MODE is on; set DEMO_MODE=false to verify a real connection.`)
  process.exit(2)
}

const client = new CmsClient(config)
const problems = []
const ok = (message) => console.log(`  ✔ ${message}`)
const fail = (message) => {
  problems.push(message)
  console.log(`  ✘ ${message}`)
}

console.log(`CMS: ${config.cmsUrl}\n`)

try {
  const site = await client.getSite()
  ok(`/api/site contractVersion=${site.contractVersion}, site=${site.id}`)
  if (site.id !== config.siteId) fail('ESHOBE_SITE_ID does not match the site the key resolves to')
  if (site.type !== 'store') fail(`site.type is "${site.type}" — a café menu needs "store"`)
  else ok('site.type is store')
  if (!site.blocks?.includes('productGrid')) fail('the site type no longer offers the productGrid block')
  if (!site.availableLocales?.includes(site.defaultLocale)) fail('defaultLocale is not in availableLocales')
  ok(`currency ${site.store?.currency}, locales ${site.availableLocales?.join(', ')}`)

  const locale = site.defaultLocale

  const taxonomy = await client.getCafeTaxonomy(locale)
  if (!taxonomy) fail('the reserved cafe_menu_category taxonomy does not exist yet (has the POS synced?)')
  else {
    const terms = await client.getCafeTerms({ taxonomyId: taxonomy.id, locale })
    ok(`café taxonomy has ${terms.length} category(ies)`)
  }

  const products = await client.listProducts({ locale, cafe: true, limit: 100 })
  if (!products.length) fail('no published POS-managed café items (menuSourceSystem) were returned')
  else {
    ok(`${products.length} published café item(s)`)
    const first = products[0]
    ok(`first item: ${first.title} — ${first.price} ${site.store.currency}, ${menuAvailability(first)}`)
    const withModifiers = products.filter((product) => (product.modifierGroups ?? []).length).length
    ok(`${withModifiers} item(s) carry add-on groups`)
    const withoutCategory = products.filter((product) => !(product.terms ?? []).length).length
    if (withoutCategory) console.log(`  ! ${withoutCategory} item(s) have no café category and will be grouped last`)
  }

  const binding = site.themeRuntime?.bindings?.home
  const pageId = typeof binding === 'string' ? binding : binding?.value?.id ?? binding?.value ?? binding?.id
  const home = pageId ? await client.getPageById({ id: String(pageId), locale }) : await client.getPage({ slug: 'home', locale })
  if (!home) {
    fail('no published home page — the theme will fall back to rendering the menu, but a bound page is expected')
  } else {
    ok(`home page "${home.title}" resolved`)
    const grid = (home.layout ?? []).find((block) => block.blockType === 'productGrid')
    if (!grid) fail('the home page has no productGrid block; the theme falls back to the menu, but check the binding')
    else if (grid.mode !== 'cafe') fail(`the productGrid block mode is "${grid.mode ?? 'catalog'}", expected "cafe"`)
    else ok(`productGrid mode=cafe limit=${grid.limit}`)
  }

  if (!config.receiptSecret) console.log('  ! ESHOBE_RECEIPT_SECRET is not set: receipts will refuse to show private details')
  if (!config.revalidateSecret) console.log('  ! ESHOBE_REVALIDATE_SECRET is not set: POST /api/revalidate will answer 503')
} catch (error) {
  fail(error.message)
}

console.log('')
if (problems.length) {
  console.error(`${problems.length} problem(s) found.`)
  process.exit(1)
}
console.log('Connection looks good (read-only checks only; no order was placed).')

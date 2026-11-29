import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const manifest = JSON.parse(await readFile(new URL('../eshobe.theme.json', import.meta.url), 'utf8'))

const PROTECTED_PLATFORM_ENV = [
  'ESHOBE_CMS_URL',
  'ESHOBE_SITE_DOMAIN',
  'ESHOBE_SITE_ID',
  'ESHOBE_API_KEY',
  'ESHOBE_DEFAULT_LOCALE',
  'ESHOBE_LOCALES',
  'ESHOBE_SITE_TYPE',
  'ESHOBE_CURRENCY',
  'ESHOBE_REVALIDATE_SECRET',
  'ESHOBE_CONTRACT_VERSION',
  'ESHOBE_PUBLIC_ORIGIN',
]

test('manifest: deployable theme contract', () => {
  assert.equal(manifest.contractVersion, 1)
  assert.match(manifest.key, /^[a-z0-9-]+$/)
  assert.ok(manifest.name)
  assert.equal(manifest.proxiesApi, true, 'direct deployments refuse a theme that does not proxy /api/*')
  assert.ok(manifest.siteTypes.includes('store'), 'the café menu is a store surface')
  assert.deepEqual(manifest.design, undefined, 'design defaults are omitted so adoption never repaints a site')
})

test('manifest: build instructions', () => {
  assert.equal(manifest.build.buildPack, 'dockerfile')
  assert.equal(manifest.build.dockerfileLocation, 'Dockerfile')
  assert.equal(manifest.build.port, 3000)
  assert.equal(manifest.build.healthCheckPath, '/api/health')
  assert.equal(manifest.build.isStatic, false)
})

test('manifest: tenant env entries cannot shadow platform keys', () => {
  const keys = manifest.env.map((entry) => entry.key)
  assert.equal(new Set(keys).size, keys.length, 'duplicate env keys are rejected by the parser')
  for (const entry of manifest.env) {
    assert.match(entry.key, /^[A-Z][A-Z0-9_]{0,63}$/)
    assert.ok(['platform', 'tenant'].includes(entry.source ?? 'tenant'))
    if ((entry.source ?? 'tenant') === 'tenant') {
      assert.ok(!PROTECTED_PLATFORM_ENV.includes(entry.key), `${entry.key} is platform-owned`)
    }
  }
})

test('manifest: runtime settings follow the shared settings standard', () => {
  for (const [key, setting] of Object.entries(manifest.settings ?? {})) {
    assert.match(key, /^[a-z][A-Za-z0-9]{0,63}$/)
    assert.ok(['boolean', 'text', 'number', 'select', 'responsiveFontSize'].includes(setting.type))
    assert.ok(['design', 'general'].includes(setting.group ?? 'general'))
    if (setting.type === 'text') assert.equal(typeof setting.default, 'string')
  }
  assert.ok(Object.keys(manifest.settings ?? {}).length <= 3, 'a café theme needs few knobs')
})

test('manifest: content slots are unique and typed', () => {
  const slots = manifest.contentSlots ?? []
  assert.equal(new Set(slots.map((slot) => slot.key)).size, slots.length)
  for (const slot of slots) {
    assert.ok(['page', 'post'].includes(slot.type))
    assert.ok(slot.labelFa)
  }
})

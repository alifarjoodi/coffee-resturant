import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import { cmsEnv, rawRequest, startMockCms, startTheme } from './helpers.mjs'

describe('visitor writes reach the CMS tenant', () => {
  let cms
  let theme

  before(async () => {
    cms = await startMockCms()
    theme = await startTheme(cmsEnv(cms))
  })

  after(async () => {
    await theme.close()
    await cms.close()
  })

  test('the proxy keeps the customer Host (fetch cannot do this)', async () => {
    cms.requests.length = 0
    const response = await rawRequest(theme.origin, '/api/checkout', {
      method: 'POST',
      headers: { host: 'cafe.test', 'content-type': 'application/json' },
      body: JSON.stringify({ serviceMode: 'takeaway', items: [{ product: 'x', quantity: 1 }], name: 'a', phone: '09120000000' }),
    })

    assert.equal(response.status, 200)
    const upstream = cms.requests.at(-1)
    assert.equal(upstream.path, '/api/checkout')
    assert.equal(upstream.host, 'cafe.test')
    assert.equal(upstream.authorization, null, 'the site key is never attached to visitor traffic')
  })

  test('a dine-in order gets its table token from the HttpOnly cookie', async () => {
    cms.requests.length = 0
    await rawRequest(theme.origin, '/api/checkout', {
      method: 'POST',
      headers: {
        host: 'cafe.test',
        'content-type': 'application/json',
        cookie: 'eshobe_table=table-token-1234',
      },
      body: JSON.stringify({ serviceMode: 'dine_in', items: [{ product: 'x', quantity: 1 }], name: 'a', phone: '09120000000' }),
    })

    const body = JSON.parse(cms.requests.at(-1).body)
    assert.equal(body.serviceMode, 'dine_in')
    assert.equal(body.tableToken, 'table-token-1234')
  })

  test('a takeaway order never carries the token', async () => {
    cms.requests.length = 0
    await rawRequest(theme.origin, '/api/checkout', {
      method: 'POST',
      headers: {
        host: 'cafe.test',
        'content-type': 'application/json',
        cookie: 'eshobe_table=table-token-1234',
      },
      body: JSON.stringify({
        serviceMode: 'takeaway',
        tableToken: 'smuggled',
        items: [{ product: 'x', quantity: 1 }],
        name: 'a',
        phone: '09120000000',
      }),
    })

    const body = JSON.parse(cms.requests.at(-1).body)
    assert.equal(body.serviceMode, 'takeaway')
    assert.equal(body.tableToken, undefined)
  })

  test('CMS API reads are proxied with Host as well', async () => {
    cms.requests.length = 0
    const response = await rawRequest(theme.origin, '/api/site', { headers: { host: 'cafe.test' } })
    assert.equal(response.status, 200)
    assert.equal(cms.requests.at(-1).host, 'cafe.test')
  })

  test('theme-owned routes do not reach the CMS', async () => {
    cms.requests.length = 0
    await rawRequest(theme.origin, '/api/health')
    await rawRequest(theme.origin, '/api/revalidate', { method: 'POST', body: '{}' })
    assert.equal(cms.requests.length, 0)
  })

  test('revalidate requires the signed body', async () => {
    const unsigned = await rawRequest(theme.origin, '/api/revalidate', { method: 'POST', body: '{"paths":[]}' })
    assert.equal(unsigned.status, 401)

    const { createHmac } = await import('node:crypto')
    const body = '{"paths":["/"]}'
    const signature = `sha256=${createHmac('sha256', 'revalidate-secret').update(body).digest('hex')}`
    const signed = await rawRequest(theme.origin, '/api/revalidate', {
      method: 'POST',
      headers: { 'x-eshobe-signature': signature },
      body,
    })
    assert.equal(signed.status, 200)
    assert.equal(JSON.parse(signed.body).revalidated, true)
  })
})

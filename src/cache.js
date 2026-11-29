/**
 * Small server-side cache for CMS reads.
 *
 * - single flight: concurrent misses share one request;
 * - stale-on-error: a CMS blip serves the last good value instead of a blank page;
 * - `invalidate()` is what the signed `POST /api/revalidate` webhook calls.
 *
 * Menu availability is POS-owned and refreshed by the CMS every ~60s, so the default
 * TTL is short (30s) and menu pages are also sent `cache-control: no-store`.
 */
export class ReadCache {
  constructor(ttlSeconds = 30) {
    this.ttl = Math.max(0, Number(ttlSeconds) || 0) * 1000
    this.entries = new Map()
    this.inflight = new Map()
  }

  async get(key, loader, { ttlSeconds } = {}) {
    const ttl = ttlSeconds === undefined ? this.ttl : Math.max(0, Number(ttlSeconds) || 0) * 1000
    const now = Date.now()
    const hit = this.entries.get(key)

    if (hit && now < hit.expires) return hit.value

    const pending = this.inflight.get(key)
    if (pending) return pending

    const promise = (async () => {
      try {
        const value = await loader()
        this.entries.set(key, { value, expires: Date.now() + ttl })
        return value
      } catch (error) {
        if (hit) {
          console.warn(JSON.stringify({ event: 'cms_read_stale', key, message: error.message }))
          return hit.value
        }
        throw error
      } finally {
        this.inflight.delete(key)
      }
    })()

    this.inflight.set(key, promise)
    return promise
  }

  /** Drop every entry whose key contains the fragment (e.g. 'site', '/api/pages'). */
  invalidate(fragment = '') {
    let removed = 0
    for (const key of [...this.entries.keys()]) {
      if (!fragment || key.includes(fragment)) {
        this.entries.delete(key)
        removed += 1
      }
    }
    return removed
  }

  clear() {
    this.entries.clear()
    this.inflight.clear()
  }
}

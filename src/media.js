/**
 * Media URLs are always relative (`/api/media/file/…`) and are streamed through the
 * CMS proxy, so they are resolved against `site.media.origin` (THEME_API.md §12).
 */
export const mediaUrl = (media, origin, size) => {
  if (!media || typeof media !== 'object') return null
  const candidate = (size && media.sizes?.[size]?.url) || media.url
  if (!candidate || typeof candidate !== 'string') return null
  try {
    return new URL(candidate, origin).toString()
  } catch {
    return null
  }
}

export const mediaAlt = (media, fallback = '') =>
  (typeof media?.alt === 'string' && media.alt) || fallback || ''

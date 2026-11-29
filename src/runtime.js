/**
 * The single import point for `@eshobe/site-runtime`.
 *
 * Money, dates, digits, theme tokens and locale helpers must never be re-implemented
 * in this theme (THEME_API.md §10). The upstream package is a workspace package of the
 * CMS and is not published to npm, so it is vendored unmodified under `vendor/` (MIT,
 * see `vendor/eshobe-site-runtime/NOTICE.md`). Swapping the vendor directory for a real
 * dependency only touches this file.
 */
export * from '../vendor/eshobe-site-runtime/dist/index.js'

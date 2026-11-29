# Vendored upstream runtime

Unmodified `src/` and `dist/` from `hamidnoshady/eshobe-cms`, path
`packages/site-runtime`, version `0.1.0`, pinned to commit
`69ce6e8235ae1313237cf67de5ee2b108d576e2d` (the commit whose `docs/THEME_API.md`
this theme implements).

Source: <https://github.com/hamidnoshady/eshobe-cms/tree/69ce6e8235ae1313237cf67de5ee2b108d576e2d/packages/site-runtime>

The upstream package declares MIT (see `LICENSE`). It is a workspace package and is
not available in the public npm registry, so its published JavaScript and types are
vendored here to keep this theme installable without private registry credentials.
No money, date, digit or theme-token implementation is forked: `src/runtime.js`
re-exports this package and every price/date/number on the site goes through it.

To update, replace this directory with a newer upstream release, review its license
and contract, then run `npm test`. Do not edit `dist/` by hand.

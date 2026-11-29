# zh 404 follow-up: static notFound() page — does NOT work (do not merge)

Branched from B1 (#557, 2cf81bb), because it relies on the B1 proxy rewrite to `/zh-hans/_flag-off-not-found` and the zh chrome catalog.

1. `src/app/[locale]/_flag-off-not-found/page.tsx` (as specified): `_` folders are private in the App Router, so no route is built. `next start`: every zh miss is still 404 with the English top-level not-found (`lang="en"`).
2. Same page as `src/app/[locale]/%5Fflag-off-not-found/page.tsx` (`%5F` = literal underscore segment): the route is built (`● /en/_flag-off-not-found`, `● /zh-hans/_flag-off-not-found`) and status stays 404 (not a streamed 200), but the prerendered HTML is Next's error shell `<html id="__next_error__">` with no `lang` and no 404 copy (see `prerendered-zh-hans-flag-off-not-found.html`, `http.txt`). The en variant is the same shell, so English flagged-off pages (e.g. `/app/rhc` when the flag is off) would regress too.

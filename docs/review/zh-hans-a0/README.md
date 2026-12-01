# A0 evidence (zh-hans full-site design, PR A0)

- `route-parity.txt` / `.json`: `node scripts/route-parity.mjs <main> <A0> --paths-from https://sofinancelab.xyz/sitemap.xml --expect /en=308 --expect /en/learn=308`.
  main = `origin/main` 3ed4a00a, A0 = this branch, both `pnpm build && next start` locally. Both servers had their
  `.next/server/route-cache` and `.next/cache/fetch-cache` cleared and were started together, so both fetched live pool data at
  the same moment. Result: 116 paths, 0 unexpected differences.
  - Pool detail pages are data-dependent: the local box often hits the 8 s snapshot timeout for some pools. Then **both** builds
    answer 404 for that slug (checked side by side: meta-metaon 200/200, spy-spyx 404/404, tsla-tslax 404/404 on a cold start).
    An earlier run showed main 200 vs A0 404 for the Robinhood Chain pools only because main served older 200s from its own
    route-cache. That was not a routing difference.
- `isr-warmup.txt`: revalidate + warm-up proof (`revalidatePath("/[locale]", "page")` → the first `/` after warm-up is a MISS).
- `*-main-vs-a0.png`: 1280 and 375, main left, A0 right; `screenshot-diff.txt` has pixel-diff percentages. Non-zero diffs on
  home 1280 and `/pools` are live pool data (card order, APR values), not layout.

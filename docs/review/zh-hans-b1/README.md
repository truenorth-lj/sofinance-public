# B1 evidence (PR #557)

Builds: base = main 593d0c1a (port 3101), head = this branch (port 3102), `next build --webpack` + `next start`, route and fetch caches cleared.

- `route-parity.txt` / `.json`: 98 paths (38 from the base sitemap; all 5 zh URLs are in the fixed list: each 200, lang=zh-Hans, self canonical, hreflang en/zh-Hans/x-default). 6 differences, all intended: hreflang added on the 5 English pages that now have a zh pair (`/learn`, 3 guides, `/blog/lp-position-out-of-range`) and the sitemap (+5 `/zh-hans/*` locs, xhtml:link 0 → 30). The 5 zh URLs are 200 by expectation; every other `/zh-hans/*` stays 404.
- `screenshot-diff.txt` + `*-main-vs-b1.png`: English pages main vs B1 at 1280/375. Only the header row changes (language switch appears): 0.530% (guides/index 1280), 0.799% (blog 1280), 0.875% (all 375).
- `zh-*-b1.png`: the zh pages at 1280/375, plus `zh-404` (`/zh-hans/fees`, still the English 404). After PM review (流动性池, how-much sentence) the zh 1280 shots were refreshed; only the Pools pill changed (375 hides the nav; the how-much paragraph is below the fold).
- `copy-table.md`: English vs 简体中文, one row per string/paragraph/list item (212 rows), generated from the shipped code.

# B3 evidence (zh use cases, zh /pools list, zh pool pages noindex)

Builds: base = main 210aa93b (port 3101), head = this branch at 36b7fb29 (port 3102; the later commit bb1159cb only relabels the Raydium withdrawUsdc fee rule and does not touch public pages). `next build` + `next start`, servers stopped by PID afterwards.

- `route-parity.txt` / `.json`: 137 paths (81 from the head sitemap plus the fixed list). New 200s by expectation: `/zh-hans/pools`, `/zh-hans/use-cases/tsla-same-stock-lp`, `/zh-hans/use-cases/spcx-same-stock-lp`; `/zh-hans/app/rwa-pairs` and `/zh-hans/pools/nope` stay 404. 7 differences:
  - intended: hreflang added on `/pools` and the 2 English use cases; `/zh-hans/pools/qqq-qqqon` 404 → 200 with lang=zh-Hans, self canonical, `noindex, follow`, no hreflang; sitemap +3 zh locs (19 → 22: `/zh-hans/pools` + 2 use cases; no `/zh-hans/pools/*`).
  - live data, not code: `/pools/spy-spyx`, `/pools/skhy-skhyx` 404 on base (its build-time snapshot lacked those Solana pools; prod serves them 200) and the extra `/pools/*` sitemap locs on head (base 11, head 32).
- `screenshot-diff.txt` + `*-main-vs-b3.png` (English pages, main vs B3): header language switch only on the use cases (0.353% / 0.875%); `/pools` 2.250% / 0.944% and `/pools/tsla-tslax` 0.383% / 0.918% = switch + live APR/TVL numbers; `/learn` 0.000%.
- `zh-*-b3.png`: `/zh-hans/pools`, `/zh-hans/pools/tsla-tslax`, both zh use cases and `/zh-hans/learn` (new 使用案例 group) at 1280/375.
- `copy-table.md`: English vs 简体中文, 156 rows (both use cases, learn index changes, every string in `src/lib/pools-copy.ts`, the B2 links that now go to `/zh-hans/pools`).

Still English on zh pool pages (C1, `/app` scope): open-position / calculator / Robinhood Chain dialogs, server reasons (`action.reason`, APR "missing" reasons), issuer names, share-multiplier and volume notes. `rwa_pairs_view` unchanged (PM asks LJ).

## Header language switch at 360px and 375px (head b056a104)

Production build of b056a104, captured with the Menu closed, then at 360px with the Menu opened (`[data-testid=nav-menu]`):

| Page | Width | Horizontal overflow | Switch visible (Menu closed) | Switch in open Menu |
|---|---|---|---|---|
| /zh-hans/learn | 360 | 0px | 0 | 1 |
| /learn | 360 | 0px | 0 | 1 |
| /zh-hans/learn | 375 | 0px | 1 (header) | n/a |
| /learn | 375 | 0px | 1 (header) | n/a |

Files: `header-zh-learn-360.png`, `header-zh-learn-360-menu-open.png`, `header-learn-360.png`, `header-learn-360-menu-open.png`, `header-zh-learn-375.png`, `header-learn-375.png`.

## Language switcher dropdown (PR #566, LJ 01:55)

Production build of the PR head, served with `next start` and captured in Chromium (`dropdown-{en,zh}-learn-{width}-{state}.png`):

| Page | Width | Trigger | Open menu (✓ = checked) | Horizontal overflow |
|---|---|---|---|---|
| /learn | 1280 | English (globe + chevron) | English✓ → /learn, 简体中文 → /zh-hans/learn; focus on English | 0px |
| /learn | 375 | EN (chevron) | same | 0px |
| /learn | 360 | not in the header | Menu panel list: English✓, 简体中文 | 0px |
| /zh-hans/learn | 1280 | 简体中文 (globe + chevron) | English → /learn, 简体中文✓ → /zh-hans/learn; focus on 简体中文 | 0px |
| /zh-hans/learn | 375 | 中文 (chevron) | same | 0px |
| /zh-hans/learn | 360 | not in the header | Menu panel list: English, 简体中文✓ | 0px |

Below 640px the trigger shows the short name of the current language (EN / 中文). The full name ("English" 107px, "简体中文" 114px) pushed the Menu button 38–45px off a 375px screen; the row has about 57px to spare. The trigger is 48px (EN) or 58px (中文).

Client JS, the gzip -9 sum of the chunks each prerendered page loads, compared with main 70aa78e8:

| Page | main | PR | Delta |
|---|---|---|---|
| /learn, /zh-hans/learn | 373,757 B | 375,296 B | +1,539 B |
| /blog | 373,753 B | 375,291 B | +1,538 B |
| /faq | 372,524 B | 374,062 B | +1,538 B |

The header ships in every marketing page's chunks, so the delta applies to every page. It covers the menu open/close/keyboard code and the Globe, ChevronDown and Check icons.

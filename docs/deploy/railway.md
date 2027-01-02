# Deploying the web app on Railway

Production runs on Vercel today. This page is how the same `release` branch also runs on Railway, so the site can be
tested there before DNS moves. Nothing here changes Vercel. Railway runs the same code with two differences until
Cloudflare is in front of it: no region notice (no trusted geo header, see Geo) and no Vercel Firewall rule; Railway
builds also upload no Sentry source maps (see Env checklist).

| Railway service | Built from | What it does |
| --- | --- | --- |
| `web` | `railway/web.Dockerfile` | Next.js server (`next start`) on `0.0.0.0:$PORT` |
| `rwa-refresh-cron` | `railway/rwa-refresh-cron.Dockerfile` | Calls `/api/internal/rwa-refresh` on a schedule, then exits |
| `rwa-base-apr-cron` | same Dockerfile as `rwa-refresh-cron` | Calls the same route with `?job=base-apr`, two hours later. Add this service in the dashboard; it is not created by a deploy |
| `Postgres` | existing | RWA / history database (already serving production through `SOFINANCE_RWA_DATABASE_URL`) |

The repository-root `Dockerfile` is the separate RWA data service. Railway always builds a root `Dockerfile` when it
finds one, so every Railway service for this repo **must** set `RAILWAY_DOCKERFILE_PATH`.

Service settings below are set in the dashboard. The Railway dashboard is the source of truth. Railway does not apply
a root `railway.json` for these services (the pre-deploy command did not run until it was set on service `web` in the
dashboard). There is no committed config file.

## Service settings

Put these services in the same Railway project as `Postgres`, region **Singapore (`asia-southeast1-eqsg3a`)**.

### `web`

| Setting | Value |
| --- | --- |
| Source | GitHub `truenorth-lj/sofinance-public`, branch `release` (same release model as Vercel), auto-deploy on |
| Region / replicas | Singapore, **1 replica** (rate limits and the ISR/data cache are per instance) |
| Variables | `RAILWAY_DOCKERFILE_PATH=railway/web.Dockerfile`, `PORT=8080`, plus the env checklist below |
| Healthcheck path | `/api/health` (liveness only: no database or RPC call), timeout 120 s |
| Restart policy | On failure, 10 retries |
| Serverless (sleep when idle) | Off |
| Networking | Generate a Railway domain on port 8080. Custom domains are added only at the DNS step |
| Pre-deploy command | `node scripts/railway-predeploy.mjs`, set in the Railway dashboard for service `web`. The dashboard is the source of truth. Runs the committed Drizzle migrator before this deployment is activated. Failure exits non-zero: Railway does not send traffic here, and the previous deployment keeps serving. See Database migrations |

### `rwa-refresh-cron`

| Setting | Value |
| --- | --- |
| Source | Same repo, branch `release` |
| Region | Singapore |
| Variables | `RAILWAY_DOCKERFILE_PATH=railway/rwa-refresh-cron.Dockerfile`, `CRON_SECRET=${{web.CRON_SECRET}}`, `SOFINANCE_RWA_REFRESH_URL=https://${{web.RAILWAY_PUBLIC_DOMAIN}}/api/internal/rwa-refresh` (fallback), `SOFINANCE_RWA_REFRESH_INTERNAL_URL=http://${{web.RAILWAY_PRIVATE_DOMAIN}}:8080/api/internal/rwa-refresh` |
| Cron schedule | `15 */4 * * *` (UTC; must equal `RWA_REFRESH_CRON` and `vercel.json`, tested) |
| Pre-deploy command | None. Do not set one on this service. The image copies `scripts/railway-predeploy.mjs` and does not contain `scripts/rwa-migrate.ts`, so if that command were set the script would log `rwa-migrate: skipped` and exit 0. Do not set `SOFINANCE_RWA_MIGRATION_DATABASE_URL` here |
| Restart policy | Never. No healthcheck, no public domain |
| Watch paths | `src/lib/rwa-refresh-trigger.ts`, `scripts/rwa-refresh-cron.ts`, `scripts/railway-predeploy.mjs`, `railway/rwa-refresh-cron.Dockerfile` |

The cron sends the same request as Vercel's cron (GET with the `CRON_SECRET` bearer). It logs only the target host,
the outcome and the HTTP status. Exit code 0 means the refresh ran, or the target answered "Refresh is disabled" (it
is the standby). Exit code 1 means misconfiguration or failure, and Railway shows the run as failed.

`SOFINANCE_RWA_REFRESH_INTERNAL_URL` is the URL the cron calls. Set it on service `rwa-refresh-cron` to
`http://${{web.RAILWAY_PRIVATE_DOMAIN}}:8080/api/internal/rwa-refresh` so the call stays on Railway private networking
and does not pass through Cloudflare (Cloudflare's proxy closes the public host around 100 s; the route's budget is
300 s). When that variable is unset or blank, the cron uses `SOFINANCE_RWA_REFRESH_URL`. Plain HTTP is accepted only
for `*.railway.internal` hosts. `web` listens on port 8080.

### `rwa-base-apr-cron`

Do not change `rwa-refresh-cron`. Add a second cron service in the same project and environment (Singapore). It uses the same image and the same GET, so the native-cron gate still applies: a standby deployment (`SOFINANCE_RWA_NATIVE_CRON_ENABLED` not `true`) answers 503 "Refresh is disabled" and this service exits 0.

| Setting | Value |
| --- | --- |
| Source | Same repo, branch `release` |
| Region | Singapore |
| Variables | `RAILWAY_DOCKERFILE_PATH=railway/rwa-refresh-cron.Dockerfile`, `CRON_SECRET=${{web.CRON_SECRET}}`, `SOFINANCE_RWA_REFRESH_URL=https://${{web.RAILWAY_PUBLIC_DOMAIN}}/api/internal/rwa-refresh?job=base-apr`, `SOFINANCE_RWA_REFRESH_INTERNAL_URL=http://${{web.RAILWAY_PRIVATE_DOMAIN}}:8080/api/internal/rwa-refresh?job=base-apr` |
| Cron schedule | `15 2-22/4 * * *` (UTC; two hours after `15 */4 * * *`. Must equal `BASE_APR_ONLY_CRON`) |
| Pre-deploy command | None. Same as `rwa-refresh-cron` |
| Restart policy | Never. No healthcheck, no public domain |
| Watch paths | Same as `rwa-refresh-cron` |

The only difference from `rwa-refresh-cron` is the schedule and `?job=base-apr` on both URLs. `job=base-apr` runs `rwa-base-apr-refresh` (three oldest Base pools). It does not run discovery or the Solana/RHC queue, and its lease row is not `rwa-apr-refresh`. The main service stays a GET with no query.

## Database migrations

Production migrations run in the `web` pre-deploy, not by hand and not from `rwa-refresh-cron`. The command is
`node scripts/railway-predeploy.mjs`. On `web` it runs `scripts/rwa-migrate.ts migrate` (the same path as
`pnpm db:migrate`): advisory lock, ledger checksums (`MIGRATION_LEDGER_MISMATCH`), and the expected-role check. Nothing
pending is a success (`applied` 0). A failed migration fails the deployment; the previous web deployment keeps serving.

`rwa-refresh-cron` does not run migrations. Its image does not contain `scripts/rwa-migrate.ts`. The dashboard
pre-deploy command on service `web` is what runs them. Do not copy the migrator or `drizzle/` into the cron image,
and do not set the migration URL on that service. One runner, no race.

The migrator is Drizzle's postgres-js migrator (`drizzle-orm` 0.45.4). It applies every pending migration inside one
transaction. `--> statement-breakpoint` only splits statements; it does not leave that transaction. `CREATE INDEX
CONCURRENTLY` and any other statement that cannot run inside a transaction are not supported. None of the committed
SQL files use `CONCURRENTLY`. The CLI session uses `statement_timeout=30s` and `lock_timeout=5s`.

The dashboard is the source of truth for the pre-deploy command. Service `web` runs
`node scripts/railway-predeploy.mjs`. Do not set that command on an image that does not contain the script: the
pre-deploy would fail and that redeploy would not go out. Clearing the dashboard command is required before
redeploying such an older image.

`pnpm db:migrate` remains the local and non-Railway path (`db/README.md`). Migrations still do not run during page
requests, process startup, or the Next.js build.

### `web`: migration URL

| Name | Build | Value |
| --- | --- | --- |
| `SOFINANCE_RWA_MIGRATION_DATABASE_URL` | runtime | `${{Postgres.DATABASE_URL}}` on service `web` only. The Postgres service's private URL (PgBouncer is off, so it is a direct session). The existing guards accept it only when the user is `SOFINANCE_RWA_DB_EXPECTED_ROLE` and the database is `sofinance`, with no disallowed query options (`sslmode=disable` is rejected). `SOFINANCE_RWA_DB_EXPECTED_ROLE` and `SOFINANCE_RWA_DB_CA_PEM` are already set on `web` and the migrator reads them |

## Who runs the refresh: never both

Each platform's cron calls its own deployment with GET. The route accepts a GET only where
`SOFINANCE_RWA_NATIVE_CRON_ENABLED=true` and `SOFINANCE_RWA_REFRESH_ENABLED=true`. Elsewhere it answers 503 "Refresh
is disabled", which the Railway cron treats as standby. Exactly one deployment owns the refresh:

1. **While Vercel serves production (now):** Vercel keeps `SOFINANCE_RWA_NATIVE_CRON_ENABLED=true`. On Railway `web`,
   set it to `false`. The Railway cron then logs `outcome: disabled` every 4 h, which shows the wiring works without
   double refreshes.
2. **Switching to Railway:** in one sitting, set Railway `web` to `true` (redeploy), then set Vercel to `false`
   (redeploy). For the minutes in between, both may run. That is harmless: every job takes a database lease and runs
   only when due, so a second call is a no-op.
3. **After DNS points at Railway:** disable the Vercel cron in the Vercel project settings. Otherwise Vercel's cron may
   call the production domain, which is now Railway. The lease still prevents a double run, but disabling it keeps
   the logs clean. `vercel.json` keeps its cron, so a rollback to Vercel needs only step 2 reversed.

## Env checklist (names only)

Enter values in the Railway dashboard, never in the repo. "public" and "sentry" = needed at build time, declared as an
`ARG` in `railway/web.Dockerfile` (Railway passes service variables to a Dockerfile build only for declared ARGs).
Changing a **public** value needs a rebuild. "runtime" = read only by the running server and never passed to the
build: Railway's Dockerfile builder has no secret mounts, so no secret is a build ARG. The build is the same keyless
build CI runs. The store-backed ISR pages (`/`, `/sitemap.xml`, `/llms.txt`)
are therefore prerendered without data; the start entry (`scripts/railway-web-start.ts`) fixes that seconds after
start: once `/api/health` answers it calls `POST /api/internal/revalidate` (CRON_SECRET bearer, Railway only, 404
elsewhere) and renders each page from the runtime env (`src/lib/isr-warmup.ts`; logs `isr-warmup ...`). Without
`CRON_SECRET` the warm-up is skipped and the pages fill in on their normal 15-minute ISR window.
`pnpm build` then writes static `public/sitemap-index.xml` and `public/sitemap-0.xml` (`scripts/write-public-sitemaps.mjs`)
from the prerendered `/sitemap.xml` body, so those two URLs are served as `public/` files. The Railway build is keyless,
so that body has no listed-pool snapshot. After the warm-up attempt, the same entry GETs `http://127.0.0.1:$PORT/sitemap.xml`
and, when the response is 200 and contains `<urlset`, overwrites the two public files atomically with the shared writer.
Otherwise it keeps the build-time files and logs `sitemap-refresh ...`. The runtime image chowns `/app` to `node`, so
`public/` is writable.

After the sitemap refresh, the same entry pings IndexNow (`src/lib/indexnow-ping.ts`;
logs `indexnow ...`) when `RAILWAY_PROJECT_ID` is set and `NEXT_PUBLIC_APP_URL` is `https://sofinancelab.xyz`.
It reads `/sitemap.xml` on the loopback server and POSTs those canonical URLs plus the sitemap index URLs to
`https://api.indexnow.org/indexnow`, using the public key file `/ccbe7823cb859a455fba5bbbcf0b87cd.txt`. A failed
ping only logs: it never fails the deploy or stops the server. IndexNow is not pinged from Vercel, local
`pnpm start`, or any cron.

### `web`: copy from Vercel Production (same names, same values)

| Name | Build | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_POSTHOG_HOST` | public | |
| `NEXT_PUBLIC_POSTHOG_KEY` | public | |
| `NEXT_PUBLIC_REOWN_PROJECT_ID` | public | |
| `NEXT_PUBLIC_SENTRY_DSN` | public | |
| `SENTRY_AUTH_TOKEN` | not used | Not a build ARG on Railway (it would sit in the build stage). The keyless Railway build skips source-map upload. To symbolicate stacks, set `SENTRY_AUTH_TOKEN` plus `SENTRY_ORG` and `SENTRY_PROJECT` as **build** env vars on a host that can pass secrets into `next build` (Vercel). Maps are deleted after upload and are not served. |
| `SENTRY_ORG` | sentry | |
| `SENTRY_PROJECT` | sentry | |
| `SENTRY_DSN` | runtime | |
| `CRON_SECRET` | runtime | ≥ 32 characters; the cron service references it |
| `DATABASE_URL` | runtime | Neon. Keep as is: `SOFINANCE_RWA_DATABASE_URL` takes precedence |
| `SOFINANCE_RWA_DATABASE_URL` | runtime | Railway Postgres TCP-proxy URL (as on Vercel) |
| `SOFINANCE_RWA_DB_CA_PEM` | runtime | Railway CA, pinned for the TCP proxy and the private network |
| `SOFINANCE_RWA_DB_PRIVATE_HOST` | runtime, optional | `postgres.railway.internal`: connect to the same database through Railway's private network (port 5432) instead of the proxy host in the URL. Credentials stay in the URL; same pinned-CA TLS. Unset = proxy (local, e2e, rollback). Needs web and Postgres in one project and environment. The driver resolves IPv6 (`autoSelectFamily`), which the private network needs. |
| `SOFINANCE_RWA_DB_ENABLED` | runtime | |
| `SOFINANCE_RWA_DB_EXPECTED_ROLE` | runtime | |
| `SOFINANCE_RWA_MIGRATION_DATABASE_URL` | runtime | `${{Postgres.DATABASE_URL}}`. Web only. See Database migrations |
| `SOFINANCE_RWA_STORE_MODE` | runtime | |
| `SOFINANCE_RWA_GATEWAY_URL` | runtime | |
| `SOFINANCE_RWA_REFRESH_ENABLED` | runtime | |
| `SOFINANCE_RWA_NATIVE_CRON_ENABLED` | runtime | **`false` on Railway** until the switch above |
| `SOFINANCE_POSITION_HISTORY_DB_ENABLED` | runtime | |
| `SOFINANCE_FEE_WALLET` | runtime | |
| `RHC_UNIV4_FEE_WALLET` | runtime | |
| `JUPITER_API_KEY` | runtime | |
| `SOLANA_RPC_URL` | runtime | |
| `SOLANA_RPC_PROVIDERS` | runtime | |
| `ALCHEMY_RPC_URL` | runtime | Expanded inside `SOLANA_RPC_PROVIDERS` (`$ALCHEMY_RPC_URL`) |
| `RHC_RPC_URL` | runtime | Dedicated Robinhood Chain RPC slot in `@sofinance/engine` (`rpc-evm/providers.ts`) |

Not needed (on Vercel, but no app code reads them): `COINGECKO_API_KEY`, `SOLAMI_DATA_API_KEY`, `SOLAMI_RPC_URL`.

### `web`: new on Railway

| Name | Build | Value |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | public | `https://sofinancelab.xyz`. **Required.** Off Vercel there is no `VERCEL_URL`, so without it MCP `signUrl` and deep links become relative paths. Also used for canonical/SEO URLs |
| `RAILWAY_DOCKERFILE_PATH` | (builder) | `railway/web.Dockerfile` |
| `PORT` | runtime | `8080` (fixed, so the domain and private URL target a known port) |
| `SOFINANCE_TRUST_CLOUDFLARE_HEADERS` | runtime | `false`, or unset. Set `true` only once the domain is proxied through Cloudflare (see Geo) |

Optional, unset on Vercel today (keep unset for parity):

| Name | Build | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` | public | |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | public | |
| `SENTRY_TRACES_SAMPLE_RATE` | runtime | |
| `SOFINANCE_SIGNING_SECRET`, `SOFINANCE_SIGNING_SECRET_PREVIOUS` | runtime | Falls back to `JUPITER_API_KEY`, as on Vercel |
| `SOFINANCE_FEE_BPS`, `SOFINANCE_RWA_DB_*` tuning | runtime | Defaults apply |

Never set `VERCEL`, `VERCEL_ENV` or `VERCEL_URL` on Railway. Without `VERCEL_ENV` the app treats itself as production,
as intended. Railway sets `RAILWAY_PROJECT_ID` and `RAILWAY_GIT_COMMIT_SHA` itself.

### `rwa-refresh-cron`

`RAILWAY_DOCKERFILE_PATH`, `CRON_SECRET` (reference `${{web.CRON_SECRET}}`), `SOFINANCE_RWA_REFRESH_URL` (public
fallback), and `SOFINANCE_RWA_REFRESH_INTERNAL_URL`.

| Name | Service | Value |
| --- | --- | --- |
| `SOFINANCE_RWA_REFRESH_INTERNAL_URL` | `rwa-refresh-cron` | `http://${{web.RAILWAY_PRIVATE_DOMAIN}}:8080/api/internal/rwa-refresh` |

Unset, the cron keeps calling `SOFINANCE_RWA_REFRESH_URL`. Set the internal URL before relying on a run that takes
longer than Cloudflare's proxy timeout.

## Geo signal and client IP

`src/lib/request-origin/` is the only place that reads edge headers:

- `country.ts` checks providers in order: Cloudflare `CF-IPCountry`, then Vercel `x-vercel-ip-country`. The first
  trusted provider with a value wins. If none has one, the country is unknown.
- `client-ip.ts` (rate limits) checks `CF-Connecting-IP` (trusted Cloudflare only), then `x-real-ip`, then the first
  `x-forwarded-for` entry.
  Railway's edge overwrites a client-sent `X-Real-IP` (checked on the `*.up.railway.app` domain on 2026-11-27: 35
  `POST /api/tx-expiry` in a minute, each with the same fake `X-Real-IP`, `X-Forwarded-For` or `CF-Connecting-IP`,
  were never limited at 30/min, while the edge logged the real, changing client addresses). So a spoofed header
  cannot choose a rate-limit bucket on Railway. Behind a
  Cloudflare proxy, `X-Real-IP` becomes a Cloudflare edge address, which is why `SOFINANCE_TRUST_CLOUDFLARE_HEADERS=true`
  (and `CF-Connecting-IP`) must come with the Cloudflare proxy.
- `trust.ts`: Cloudflare headers are believed only with `SOFINANCE_TRUST_CLOUDFLARE_HEADERS=true`. Vercel's geo
  header is believed everywhere except on Railway, where a client could send it.

**Unknown country (no trusted geo header) = today's missing-header behavior.** The proxy neither sets nor clears the
`sf_region_notice` cookie. A first-time visitor sees no region notice, and a visitor who already has the flag cookie
keeps seeing it until it expires (24 h). Nobody is ever blocked. So on Railway without Cloudflare, the region notice is
simply not shown. Putting Cloudflare (proxied) in front and setting `SOFINANCE_TRUST_CLOUDFLARE_HEADERS=true` brings it
back.

## Releases

Railway deploys `release` on push, exactly like Vercel, so `ship-pr.sh` (merge to `main`, "merged, not deployed") is
unchanged. `promote-release.sh` waits for a GitHub Deployment in environment `Production` with status `success`, which
Vercel's GitHub app creates. It needs a Railway-aware check before Railway is the production target (see the PR that
added this page).

## Vercel-specific behavior and what replaces it

| Vercel feature | In this repo | On Railway |
| --- | --- | --- |
| Cron (`vercel.json`) | `/api/internal/rwa-refresh` | `rwa-refresh-cron` service |
| `ignoreCommand` (`scripts/vercel-ignore-build.sh`) | skips doc-only builds | Not needed: Railway builds are free. Optional watch paths |
| `maxDuration` exports | 60 / 120 / 300 s caps | No function cap. Routes self-budget (refresh: 240 s); Railway's proxy allows 15 min |
| `after()` (MCP analytics) | runs on `waitUntil` | Runs in the long-lived process |
| ISR / `unstable_cache` / `revalidate` | Vercel data cache | Filesystem cache under `.next`, per instance, cleared on deploy. Fine with 1 replica |
| Image optimization | Vercel | `sharp` in the container |
| `x-vercel-ip-country` | region notice | `request-origin/country.ts` (above) |
| `VERCEL`, `VERCEL_ENV`, `VERCEL_URL` | DB TLS rule, preview flags, public base URL | Unset: production behavior. `NEXT_PUBLIC_APP_URL` supplies the base URL |
| Vercel Firewall rate-limit rule | dashboard only (not in code) | **Not replaced yet.** In-app per-IP limits still apply. Add Cloudflare rules if needed |
| Global CDN | static assets and pages | Served from Singapore. Cloudflare in front is optional |

There are no `@vercel/*` packages, Edge Config, KV or Blob, and no Vercel Analytics or Speed Insights.

## Rollback

Vercel stays deployed and untouched until DNS moves. Before DNS: delete or stop the Railway services, with no user
impact. After DNS: point the records back at Vercel and reverse the refresh switch above.

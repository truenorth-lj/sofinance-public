# RWA database migrations

`src/db/schema.ts` is the typed Drizzle schema. Commit schema changes together with
`drizzle/*.sql` and `drizzle/meta/*`; the generated SQL is reviewed before applying it.
`PostgresRwaStore` uses Drizzle ORM for reads, joins, upserts and transactions. The
few PostgreSQL-specific statements (lease timing and atomic daily roster insert)
use parameterized Drizzle `sql`.

```sh
pnpm db:generate                 # generate a migration locally; no database connection
pnpm db:baseline                 # one-time adoption of the existing five tables
pnpm db:migrate                  # apply pending committed migrations
```

The CLI reads `SOFINANCE_RWA_MIGRATION_DATABASE_URL` from `.env.local` or its process
environment. Database stays `sofinance`. `SOFINANCE_RWA_DB_EXPECTED_ROLE` defaults to
`sofinance`; set it explicitly to `sofinance_owner` for the Railway production database
and for the public Neon target. Only these two role values are accepted. URL and SQL
identity guards both compare against the selected role. Never create/reset the owner
password to satisfy the legacy default. Runtime uses `DATABASE_URL`; CLI never falls back to it.
Neon migration URLs must use the direct endpoint with CA and hostname verification.
The CLI still reserves a direct session for its advisory lock and uses `max: 2`.
Never run session advisory locks through the pooler.

Baseline first builds the initial migration in a disposable schema and compares
columns, defaults, constraints and indexes with the existing tables. It refuses
drift or a partial schema, then records the initial migration in
`drizzle.__drizzle_migrations` without rewriting business tables. Repeating it is
safe before any subsequent migrations. An existing schema without a registered
baseline is refused by `db:migrate`; a fresh database runs the initial migration.
Both commands share an advisory lock and validate migration checksums before
calling the official Drizzle postgres-js migrator. Changing already applied SQL
is refused; create a new migration instead.

On Railway, the `web` pre-deploy runs this same `migrate` command
(`node scripts/railway-predeploy.mjs`, see `docs/deploy/railway.md`). Set
`SOFINANCE_RWA_MIGRATION_DATABASE_URL=${{Postgres.DATABASE_URL}}` on the `web` service
only. The cron image does not carry the migrator, so it does not apply SQL. Nothing
pending exits 0. A failed migration fails that web deployment and leaves the previous
one serving. `pnpm db:migrate` remains the command for a local or other non-Railway database.

The Drizzle postgres-js migrator (0.45.4) runs every pending migration in one transaction.
Statement breakpoints split SQL only; they do not leave the transaction. Migrations that
must not run inside a transaction (`CREATE INDEX CONCURRENTLY`) are not supported. The CLI
session sets `statement_timeout=30s` and `lock_timeout=5s`.

Migrations run as that deployment step, never during page requests,
service startup or Next.js build. Do not edit applied migration SQL or use destructive
schema push. Existing gateway mode remains the default for compatible rollout.
`SOFINANCE_RWA_STORE_MODE=neon` selects one shared server-only postgres-js pool for
RWA and position on Vercel, ignoring any stale gateway URL. A connection failure
fails closed; it cannot select the gateway implicitly. See
[the cutover procedure](neon-vercel-cutover.md) before changing production writers.

This implementation deliberately selects **direct runtime**, because transaction
pooler startup settings are unproven. `-pooler` hosts are rejected, `prepare:false`
remains set, and every direct session gets `search_path`, configured
`statement_timeout`, `lock_timeout=3s`, `transaction_timeout=8s` at startup. The
existing transaction-local eight-second fences remain. PG17+ is required (public
target is PG18); URL options cannot override these settings. TLS uses trusted CA
and Node hostname validation; no insecure fallback. The first store operation
also verifies `current_database()`, `current_user` and PG version before business SQL.
Only URL `sslmode=require|verify-ca|verify-full`, `sslrootcert=system`, and
`channel_binding=require|prefer` hints are accepted and removed before postgres-js
startup parsing. The TLS setting is independently enforced; this client does not
claim SCRAM channel-binding support.

The full refresh is called on two clocks. They are not the same schedule.

`vercel.json` schedules GET `/api/internal/rwa-refresh` at `15 */4 * * *`
(minute 15, every 4 hours, UTC). The route accepts that GET only when
`SOFINANCE_RWA_NATIVE_CRON_ENABLED=true`, `SOFINANCE_RWA_REFRESH_ENABLED=true`,
the Bearer `CRON_SECRET` matches and is at least 32 characters, and the deployment
is not a preview (`VERCEL_ENV` is unset or `production`). GET ignores `force` and
every query key except `job`, and has no body. No `job`, or `job=full`, is this full
run. `job=base-apr` is the Base-only APR run (`rwa-base-apr-refresh`): three oldest Base
pools, no Solana/RHC queue. On Railway the `rwa-refresh-cron` service sends the same
GET on the same schedule; a second service sends GET with `?job=base-apr` on
`15 2-22/4 * * *` (see `docs/deploy/railway.md`). Which deployment owns the refresh
is set by `SOFINANCE_RWA_NATIVE_CRON_ENABLED`.

The gateway process (`scripts/rwa-data-service.ts`) is the 15-minute tick. When
`SOFINANCE_RWA_SCHEDULER_ENABLED=true` and `SOFINANCE_RWA_REFRESH_URL` is set, it
POSTs `{}` to that HTTPS URL every `DEFAULT_RWA_SCHEDULER_INTERVAL_MS` (900000;
override with `SOFINANCE_RWA_SCHEDULER_INTERVAL_MS`). The POST is accepted only
when `SOFINANCE_RWA_REFRESH_ENABLED=true`, the Bearer `CRON_SECRET` is valid, and
the deployment is not a preview. `SOFINANCE_RWA_NATIVE_CRON_ENABLED` does not apply
to POST. POST requires a strict JSON object and may set `force` or `job` (`full` or `base-apr`).

Discovery stays due every 15 minutes and APR every 5 minutes by default
(`SOFINANCE_RWA_DISCOVERY_INTERVAL_MS`, `SOFINANCE_RWA_APR_INTERVAL_MS`). A probe
runs a job only when that job is already due, so neither clock refreshes APR every
five minutes. A pool's Taipei-day history row is the first successful refresh at
or after 08:00 Asia/Taipei; a day with no such refresh stays missing.

Token icons use `rwa_token_icon` (`drizzle/0002_token-icons.sql`): one row per token
(`chain`, `address`) holding an icon link (never an image file) and its `source`. The
daily rwa-discovery job fills it after the pool scan (Solana: Jupiter → Raydium →
manual list; Robinhood Chain: DexScreener → GeckoTerminal → manual list), keeping only
links on `ICON_HOSTS`. `/api/rwa-pairs` returns them as `tokenIcons`. The Railway `web`
pre-deploy applies committed migrations; the build and the cron do not. For a database
that is not that deploy, run `pnpm db:migrate` (on the public Neon target with
`SOFINANCE_RWA_DB_EXPECTED_ROLE=sofinance_owner`). Until the migration is applied,
or while the table is empty, reads return the manual list only and the cards fall back
to Raydium's icon path and initials; the save step records an issue and does not fail
discovery. The next cron after the migration fills the table.

Meteora daily TVL uses `rwa_meteora_tvl_daily` (`drizzle/0004_meteora-daily-tvl.sql`): one row per
Meteora DLMM pool and UTC day (`snapshot_date`) with the TVL the Meteora datapi pool endpoint reported. There is no
schedule of its own: inside the existing APR refresh (`rwa-apr-refresh`, Meteora lane), the first run of each UTC day
reads every listed Meteora pool (engine allowlist plus the Meteora feed's unblocked pools) and inserts its row; later
runs that day only fill pools still missing (insert, `ON CONFLICT DO NOTHING`, so the first value of the day wins). The
feed's `tvl_usd` is not reused. `/api/pool-daily-apr` divides a day's LP-share fees (gross fees minus protocol fees) by that day's row and uses today's TVL for
other days (the details say how many days had a stored TVL). Until the migration is applied, the cron reports
`Meteora TVL: METEORA_TVL_UNAVAILABLE` as an issue and the daily APR keeps using today's TVL.

Position performance uses two additional tables: `position_history_state` for
fenced synchronization progress and `position_history_transactions` for receipts
and parsed event arrays. `drizzle/0007_position-history-multi-program.sql` widens
those tables from Raydium CLMM to Raydium, Meteora DLMM, Orca Whirlpool and Byreal
CLMM without rewriting existing Raydium rows. Apply the committed migration and
deploy the gateway before setting `SOFINANCE_POSITION_HISTORY_DB_ENABLED=true` on
Vercel (or verify the Neon store after migration and copy). Until that migration
is applied, Meteora/Orca/Byreal history writes that the old Raydium-only check
rejects fall back to the in-memory RPC reader. Position
history updates only when queried; the existing RWA scheduler does not scan it.
Current prices, liquidity and unclaimed fees are still read on every lookup.
Each lookup fetches at most `maxSignatures` transaction details (1–500, default
100). The reader resumes incomplete history on subsequent views. A position is
bounded to 10,000 stored signatures and 3.5 MB per snapshot; oversized metadata
fails closed, and raw receipts are replayed within a byte budget.
Complete history also has an eight-second process cache (64 entries, 8 MiB).
It caches neither ownership nor current valuation. A changed position-account
fingerprint misses the cache; successful transaction verification invalidates
it. Browser dirty markers send `refreshHistory=1` across server instances and
retain required signatures until finalized history includes them (or finalized
failure is verified). Pending history and errors are never cached. MCP callers
can use `refreshHistory` and `historyAfterSignatures` for the same guarantee.

Opt-in integration tests create and remove only disposable schemas in the
dedicated database. `src/db/public-migrate.integration.test.ts` is the exception:
it calls `runRwaMigrations(..., "migrate")` on `public` (advisory lock, `drizzle`
ledger, committed SQL) and repeats that call. Point `RWA_DB_TEST_URL` at a fresh
`sofinance` database, or one whose `public` schema is already fully migrated.
Run that file alone first; it shares the migration advisory lock with
`src/db/migrations.integration.test.ts`.

```sh
RWA_DB_TEST_URL='<test connection>' pnpm exec vitest run --maxWorkers=1 \
  src/db/public-migrate.integration.test.ts
RWA_DB_TEST_URL='<test connection>' pnpm exec vitest run --maxWorkers=4 \
  src/db/migrations.integration.test.ts \
  src/lib/rwa-database.integration.test.ts \
  src/lib/rwa-postgres-store.integration.test.ts \
  src/lib/position-history-postgres-store.integration.test.ts \
  src/lib/stock-entry-price-postgres-store.integration.test.ts
```

## Railway fallback target

Production can point at a Railway Postgres (PG18, database `sofinance`, role `sofinance_owner`)
reached through its public TCP proxy (`*.proxy.rlwy.net`). Railway's server certificate is
self-signed, so two settings are required together:

- `SOFINANCE_RWA_DATABASE_URL`: the Railway proxy URL. It takes precedence over `DATABASE_URL`,
  which stays untouched; deleting this variable (and redeploying) switches back.
- `SOFINANCE_RWA_DB_CA_PEM`: the Railway `root-ca` certificate (public, not a credential). The
  Railway endpoint is then verified against this CA only (no system roots), and the leaf must be
  the Railway Postgres certificate (SAN `localhost`). Without it the Railway host is refused on
  Vercel. Neon endpoints keep system-root CA and hostname verification.

The certificate rotates only when the Railway service regenerates it (820-day validity); update
`SOFINANCE_RWA_DB_CA_PEM` if the root changes.

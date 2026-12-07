// Introspected from the existing five tables; keep SQL constraints and names stable.
import type { RwaPairRow } from "../lib/rwa-pairs";
import type { PoolRangeAprPayload } from "../lib/range-apr/types";
import type { StoredProfile } from "../lib/rwa-store-types";
import { pgTable, check, text, uuid, integer, jsonb, timestamp, index, foreignKey, numeric, bigint, primaryKey, date, boolean } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"



export const rwaFeedState = pgTable("rwa_feed_state", {
	feedKey: text("feed_key").primaryKey().notNull(),
	generationId: uuid("generation_id"),
	scanMaxPages: integer("scan_max_pages").default(10).notNull(),
	pagesFetched: integer("pages_fetched").default(0).notNull(),
	scannedPools: integer("scanned_pools").default(0).notNull(),
	pagePoolCounts: jsonb("page_pool_counts").$type<number[]>().default([]).notNull(),
	publishedAt: timestamp("published_at", { withTimezone: true, mode: 'string' }),
	qualificationObservedAt: jsonb("qualification_observed_at").default({}).notNull(),
	pairingRuleVersion: text("pairing_rule_version").notNull(),
	summary: jsonb().default({}).notNull(),
}, () => [
	check("rwa_feed_state_check", sql`(pages_fetched >= 0) AND (pages_fetched <= scan_max_pages)`),
	check("rwa_feed_state_check1", sql`(generation_id IS NULL) = (published_at IS NULL)`),
	check("rwa_feed_state_feed_key_check", sql`length(btrim(feed_key)) > 0`),
	check("rwa_feed_state_page_pool_counts_check", sql`jsonb_typeof(page_pool_counts) = 'array'::text`),
	check("rwa_feed_state_pairing_rule_version_check", sql`length(btrim(pairing_rule_version)) > 0`),
	check("rwa_feed_state_qualification_observed_at_check", sql`jsonb_typeof(qualification_observed_at) = 'object'::text`),
	check("rwa_feed_state_scan_max_pages_check", sql`(scan_max_pages >= 1) AND (scan_max_pages <= 30)`),
	check("rwa_feed_state_scanned_pools_check", sql`scanned_pools >= 0`),
	check("rwa_feed_state_summary_check", sql`jsonb_typeof(summary) = 'object'::text`),
]);

export const rwaPoolLatest = pgTable("rwa_pool_latest", {
	poolAddress: text("pool_address").primaryKey().notNull(),
	/** Added in 0003: which chain/protocol the row belongs to (existing rows: solana / raydium-clmm). */
	chain: text().default('solana').notNull(),
	protocol: text().default('raydium-clmm').notNull(),
	feedKey: text("feed_key").notNull(),
	mintA: text("mint_a").notNull(),
	mintB: text("mint_b").notNull(),
	symbolA: text("symbol_a").notNull(),
	symbolB: text("symbol_b").notNull(),
	tvlUsd: numeric("tvl_usd", { mode: "number" }),
	volume24hUsd: numeric("volume_24h_usd", { mode: "number" }),
	fees24hUsd: numeric("fees_24h_usd", { mode: "number" }),
	feeRate: numeric("fee_rate", { mode: "number" }),
	poolFeeAprPct: numeric("pool_fee_apr_pct", { mode: "number" }),
	details: jsonb().$type<Partial<RwaPairRow>>().default({}).notNull(),
	sourcePage: integer("source_page").notNull(),
	lastSeenGeneration: uuid("last_seen_generation").notNull(),
	firstSeenAt: timestamp("first_seen_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	metricsObservedAt: timestamp("metrics_observed_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
	index("rwa_pool_latest_feed_generation_page_idx").using("btree", table.feedKey, table.lastSeenGeneration, table.sourcePage),
	foreignKey({
			columns: [table.feedKey],
			foreignColumns: [rwaFeedState.feedKey],
			name: "rwa_pool_latest_feed_key_fkey"
		}).onDelete("restrict"),
	check("rwa_pool_latest_check", sql`last_seen_at >= first_seen_at`),
	check("rwa_pool_latest_details_check", sql`jsonb_typeof(details) = 'object'::text`),
	check("rwa_pool_latest_fee_rate_check", sql`(fee_rate >= (0)::numeric) AND (fee_rate <= (1)::numeric)`),
	check("rwa_pool_latest_fees_24h_usd_check", sql`(fees_24h_usd >= (0)::numeric) AND (fees_24h_usd < 'Infinity'::numeric)`),
	check("rwa_pool_latest_mint_a_check", sql`(chain = 'solana' AND mint_a ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') OR (chain = 'robinhood' AND mint_a ~ '^0x[0-9a-f]{40}$')`),
	check("rwa_pool_latest_mint_b_check", sql`(chain = 'solana' AND mint_b ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') OR (chain = 'robinhood' AND mint_b ~ '^0x[0-9a-f]{40}$')`),
	check("rwa_pool_latest_pool_address_check", sql`(chain = 'solana' AND pool_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') OR (chain = 'robinhood' AND pool_address ~ '^0x[0-9a-f]{64}$')`),
	check("rwa_pool_latest_chain_protocol_check", sql`(chain = 'solana' AND protocol IN ('raydium-clmm', 'orca-whirlpool', 'meteora-dlmm')) OR (chain = 'robinhood' AND protocol = 'uniswap-v4-rhc')`),
	check("rwa_pool_latest_pool_fee_apr_pct_check", sql`(pool_fee_apr_pct >= (0)::numeric) AND (pool_fee_apr_pct < 'Infinity'::numeric)`),
	check("rwa_pool_latest_source_page_check", sql`(source_page >= 1) AND (source_page <= 30)`),
	check("rwa_pool_latest_symbol_a_check", sql`length(btrim(symbol_a)) > 0`),
	check("rwa_pool_latest_symbol_b_check", sql`length(btrim(symbol_b)) > 0`),
	check("rwa_pool_latest_tvl_usd_check", sql`(tvl_usd >= (0)::numeric) AND (tvl_usd < 'Infinity'::numeric)`),
	check("rwa_pool_latest_volume_24h_usd_check", sql`(volume_24h_usd >= (0)::numeric) AND (volume_24h_usd < 'Infinity'::numeric)`),
]);

export const rwaAprLatest = pgTable("rwa_apr_latest", {
	poolAddress: text("pool_address").primaryKey().notNull(),
	/** Added in 0003: which chain/protocol the row belongs to (existing rows: solana / raydium-clmm). */
	chain: text().default('solana').notNull(),
	protocol: text().default('raydium-clmm').notNull(),
	payload: jsonb().$type<PoolRangeAprPayload>(),
	payloadSnapshotAt: timestamp("payload_snapshot_at", { withTimezone: true, mode: 'string' }),
	chainObservedAt: timestamp("chain_observed_at", { withTimezone: true, mode: 'string' }),
	economicsObservedAt: timestamp("economics_observed_at", { withTimezone: true, mode: 'string' }),
	volumeObservedAt: timestamp("volume_observed_at", { withTimezone: true, mode: 'string' }),
	payloadSchemaVersion: integer("payload_schema_version").default(1).notNull(),
	algorithmVersion: text("algorithm_version").notNull(),
	referenceCapitalUsd: numeric("reference_capital_usd", { mode: "number" }).default(100).notNull(),
	profileCache: jsonb("profile_cache").$type<StoredProfile>(),
	lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true, mode: 'string' }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	lastAttemptStatus: text("last_attempt_status").notNull(),
	lastAttemptIssues: jsonb("last_attempt_issues").$type<string[]>().default([]).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.poolAddress],
			foreignColumns: [rwaPoolLatest.poolAddress],
			name: "rwa_apr_latest_pool_address_fkey"
		}).onDelete("restrict"),
	check("rwa_apr_latest_pool_address_check", sql`(chain = 'solana' AND pool_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') OR (chain = 'robinhood' AND pool_address ~ '^0x[0-9a-f]{64}$')`),
	check("rwa_apr_latest_chain_protocol_check", sql`(chain = 'solana' AND protocol IN ('raydium-clmm', 'orca-whirlpool', 'meteora-dlmm')) OR (chain = 'robinhood' AND protocol = 'uniswap-v4-rhc')`),
	check("rwa_apr_latest_algorithm_version_check", sql`length(btrim(algorithm_version)) > 0`),
	check("rwa_apr_latest_check", sql`(payload IS NULL) = (payload_snapshot_at IS NULL)`),
	check("rwa_apr_latest_check1", sql`(payload IS NULL) OR ((payload ? 'poolId'::text) AND ((payload ->> 'poolId'::text) = pool_address))`),
	check("rwa_apr_latest_last_attempt_issues_check", sql`jsonb_typeof(last_attempt_issues) = 'array'::text`),
	check("rwa_apr_latest_last_attempt_status_check", sql`last_attempt_status = ANY (ARRAY['ok'::text, 'degraded'::text, 'error'::text])`),
	check("rwa_apr_latest_payload_check", sql`(payload IS NULL) OR (jsonb_typeof(payload) = 'object'::text)`),
	check("rwa_apr_latest_payload_schema_version_check", sql`payload_schema_version >= 1`),
	check("rwa_apr_latest_profile_cache_check", sql`(profile_cache IS NULL) OR (jsonb_typeof(profile_cache) = 'object'::text)`),
	check("rwa_apr_latest_reference_capital_usd_check", sql`(reference_capital_usd > (0)::numeric) AND (reference_capital_usd < 'Infinity'::numeric)`),
]);

export const backgroundJobState = pgTable("background_job_state", {
	jobKey: text("job_key").primaryKey().notNull(),
	leaseOwner: uuid("lease_owner"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	leaseEpoch: bigint("lease_epoch", { mode: "number" }).default(0).notNull(),
	leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: 'string' }),
	nextDueAt: timestamp("next_due_at", { withTimezone: true, mode: 'string' }),
	lastStartedAt: timestamp("last_started_at", { withTimezone: true, mode: 'string' }),
	lastCompletedAt: timestamp("last_completed_at", { withTimezone: true, mode: 'string' }),
	lastSuccessAt: timestamp("last_success_at", { withTimezone: true, mode: 'string' }),
	lastStatus: text("last_status").default('idle').notNull(),
	consecutiveFailures: integer("consecutive_failures").default(0).notNull(),
	lastDurationMs: integer("last_duration_ms"),
	lastError: jsonb("last_error"),
	lastSummary: jsonb("last_summary"),
	progress: jsonb(),
}, () => [
	check("background_job_state_check", sql`(lease_owner IS NULL) = (lease_expires_at IS NULL)`),
	check("background_job_state_check1", sql`(last_status <> 'running'::text) OR (lease_owner IS NOT NULL)`),
	check("background_job_state_consecutive_failures_check", sql`consecutive_failures >= 0`),
	check("background_job_state_job_key_check", sql`length(btrim(job_key)) > 0`),
	check("background_job_state_last_duration_ms_check", sql`last_duration_ms >= 0`),
	check("background_job_state_last_error_check", sql`(last_error IS NULL) OR (jsonb_typeof(last_error) = 'object'::text)`),
	check("background_job_state_last_status_check", sql`last_status = ANY (ARRAY['idle'::text, 'running'::text, 'ok'::text, 'partial'::text, 'error'::text])`),
	check("background_job_state_last_summary_check", sql`(last_summary IS NULL) OR (jsonb_typeof(last_summary) = 'object'::text)`),
	check("background_job_state_lease_epoch_check", sql`lease_epoch >= 0`),
	check("background_job_state_progress_check", sql`(progress IS NULL) OR (jsonb_typeof(progress) = 'object'::text)`),
]);

export const rwaAprDaily = pgTable("rwa_apr_daily", {
	poolAddress: text("pool_address").notNull(),
	/** Added in 0003: which chain/protocol the row belongs to (existing rows: solana / raydium-clmm). */
	chain: text().default('solana').notNull(),
	protocol: text().default('raydium-clmm').notNull(),
	snapshotDate: date("snapshot_date").notNull(),
	scheduledFor: timestamp("scheduled_for", { withTimezone: true, mode: 'string' }).notNull(),
	capturedAt: timestamp("captured_at", { withTimezone: true, mode: 'string' }),
	status: text().default('pending').notNull(),
	mintA: text("mint_a").notNull(),
	mintB: text("mint_b").notNull(),
	symbolA: text("symbol_a").notNull(),
	symbolB: text("symbol_b").notNull(),
	tvlUsd: numeric("tvl_usd", { mode: "number" }),
	volume24hUsd: numeric("volume_24h_usd", { mode: "number" }),
	fees24hUsd: numeric("fees_24h_usd", { mode: "number" }),
	poolFeeAprPct: numeric("pool_fee_apr_pct", { mode: "number" }),
	poolMetricsObservedAt: timestamp("pool_metrics_observed_at", { withTimezone: true, mode: 'string' }),
	highestRangeAprPct: numeric("highest_range_apr_pct", { mode: "number" }),
	highestRangeId: text("highest_range_id"),
	tickLower: integer("tick_lower"),
	tickUpper: integer("tick_upper"),
	priceLower: numeric("price_lower", { mode: "number" }),
	priceUpper: numeric("price_upper", { mode: "number" }),
	presets: jsonb().$type<PoolRangeAprPayload["presets"]>().default([]).notNull(),
	referenceCapitalUsd: numeric("reference_capital_usd", { mode: "number" }).default(100).notNull(),
	algorithmVersion: text("algorithm_version").notNull(),
	payloadSchemaVersion: integer("payload_schema_version").default(1).notNull(),
	chainObservedAt: timestamp("chain_observed_at", { withTimezone: true, mode: 'string' }),
	economicsObservedAt: timestamp("economics_observed_at", { withTimezone: true, mode: 'string' }),
	volumeObservedAt: timestamp("volume_observed_at", { withTimezone: true, mode: 'string' }),
	sample: jsonb().$type<Partial<PoolRangeAprPayload["sample"]>>().default({}).notNull(),
	failureReason: text("failure_reason"),
	finalizedAt: timestamp("finalized_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("rwa_apr_daily_date_pool_idx").using("btree", table.snapshotDate, table.poolAddress),
	foreignKey({
			columns: [table.poolAddress],
			foreignColumns: [rwaPoolLatest.poolAddress],
			name: "rwa_apr_daily_pool_address_fkey"
		}).onDelete("restrict"),
	primaryKey({ columns: [table.poolAddress, table.snapshotDate], name: "rwa_apr_daily_pkey"}),
	check("rwa_apr_daily_pool_address_check", sql`(chain = 'solana' AND pool_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') OR (chain = 'robinhood' AND pool_address ~ '^0x[0-9a-f]{64}$')`),
	check("rwa_apr_daily_chain_protocol_check", sql`(chain = 'solana' AND protocol IN ('raydium-clmm', 'orca-whirlpool', 'meteora-dlmm')) OR (chain = 'robinhood' AND protocol = 'uniswap-v4-rhc')`),
	check("rwa_apr_daily_algorithm_version_check", sql`length(btrim(algorithm_version)) > 0`),
	check("rwa_apr_daily_check", sql`snapshot_date = ((scheduled_for AT TIME ZONE 'Asia/Taipei'::text))::date`),
	check("rwa_apr_daily_check1", sql`(tick_lower IS NULL) = (tick_upper IS NULL)`),
	check("rwa_apr_daily_check2", sql`(tick_lower IS NULL) OR (tick_lower < tick_upper)`),
	check("rwa_apr_daily_check3", sql`(price_lower IS NULL) = (price_upper IS NULL)`),
	check("rwa_apr_daily_check4", sql`(price_lower IS NULL) OR (price_lower < price_upper)`),
	check("rwa_apr_daily_check5", sql`(captured_at IS NULL) OR (captured_at >= scheduled_for)`),
	check("rwa_apr_daily_check6", sql`(status <> 'pending'::text) OR (finalized_at IS NULL)`),
	check("rwa_apr_daily_check7", sql`(status = 'pending'::text) OR (finalized_at IS NOT NULL)`),
	check("rwa_apr_daily_check8", sql`(status <> 'ok'::text) OR ((highest_range_apr_pct IS NOT NULL) AND (highest_range_id IS NOT NULL) AND (tick_lower IS NOT NULL) AND (price_lower IS NOT NULL) AND (captured_at IS NOT NULL))`),
	check("rwa_apr_daily_check9", sql`(status = 'ok'::text) OR ((highest_range_apr_pct IS NULL) AND (highest_range_id IS NULL) AND (tick_lower IS NULL) AND (tick_upper IS NULL) AND (price_lower IS NULL) AND (price_upper IS NULL))`),
	check("rwa_apr_daily_fees_24h_usd_check", sql`(fees_24h_usd >= (0)::numeric) AND (fees_24h_usd < 'Infinity'::numeric)`),
	check("rwa_apr_daily_highest_range_apr_pct_check", sql`(highest_range_apr_pct >= (0)::numeric) AND (highest_range_apr_pct < 'Infinity'::numeric)`),
	check("rwa_apr_daily_highest_range_id_check", sql`highest_range_id = ANY (ARRAY['micro'::text, 'tight'::text, 'standard'::text, 'wide'::text])`),
	check("rwa_apr_daily_mint_a_check", sql`(chain = 'solana' AND mint_a ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') OR (chain = 'robinhood' AND mint_a ~ '^0x[0-9a-f]{40}$')`),
	check("rwa_apr_daily_mint_b_check", sql`(chain = 'solana' AND mint_b ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') OR (chain = 'robinhood' AND mint_b ~ '^0x[0-9a-f]{40}$')`),
	check("rwa_apr_daily_payload_schema_version_check", sql`payload_schema_version >= 1`),
	check("rwa_apr_daily_pool_fee_apr_pct_check", sql`(pool_fee_apr_pct >= (0)::numeric) AND (pool_fee_apr_pct < 'Infinity'::numeric)`),
	check("rwa_apr_daily_presets_check", sql`jsonb_typeof(presets) = 'array'::text`),
	check("rwa_apr_daily_price_lower_check", sql`(price_lower > (0)::numeric) AND (price_lower < 'Infinity'::numeric)`),
	check("rwa_apr_daily_price_upper_check", sql`(price_upper > (0)::numeric) AND (price_upper < 'Infinity'::numeric)`),
	check("rwa_apr_daily_reference_capital_usd_check", sql`(reference_capital_usd > (0)::numeric) AND (reference_capital_usd < 'Infinity'::numeric)`),
	check("rwa_apr_daily_sample_check", sql`jsonb_typeof(sample) = 'object'::text`),
	check("rwa_apr_daily_status_check", sql`status = ANY (ARRAY['pending'::text, 'ok'::text, 'degraded'::text, 'failed'::text, 'missing'::text])`),
	check("rwa_apr_daily_symbol_a_check", sql`length(btrim(symbol_a)) > 0`),
	check("rwa_apr_daily_symbol_b_check", sql`length(btrim(symbol_b)) > 0`),
	check("rwa_apr_daily_tvl_usd_check", sql`(tvl_usd >= (0)::numeric) AND (tvl_usd < 'Infinity'::numeric)`),
	check("rwa_apr_daily_volume_24h_usd_check", sql`(volume_24h_usd >= (0)::numeric) AND (volume_24h_usd < 'Infinity'::numeric)`),
]);

// This app observes only mainnet Raydium CLMM; fixed fields prevent accidental reuse
// of a position mint's checkpoint with a different chain or program.
export const positionHistoryState = pgTable("position_history_state", {
  positionMint: text("position_mint").primaryKey().notNull(),
  network: text("network").default("mainnet-beta").notNull(),
  programId: text("program_id").default("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK").notNull(),
  context: jsonb("context").$type<import("../lib/position-history-store-types").PositionContext>().notNull(),
  headSignature: text("head_signature"),
  backfillBefore: text("backfill_before"),
  deltaBefore: text("delta_before"),
  deltaHead: text("delta_head"),
  complete: boolean("complete").default(false).notNull(),
  parserVersion: integer("parser_version").notNull(),
  revision: bigint("revision", { mode: "number" }).default(0).notNull(),
  leaseOwner: uuid("lease_owner"),
  leaseEpoch: bigint("lease_epoch", { mode: "number" }).default(0).notNull(),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: "string" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, () => [
  check("position_history_state_identity_check", sql`network = 'mainnet-beta' AND program_id = 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK' AND position_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'`),
  check("position_history_state_context_check", sql`jsonb_typeof(context) = 'object' AND context->>'positionMint' = position_mint`),
  check("position_history_state_cursor_check", sql`(head_signature IS NULL OR head_signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$') AND (backfill_before IS NULL OR backfill_before ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$') AND (delta_before IS NULL OR delta_before ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$') AND (delta_head IS NULL OR delta_head ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$')`),
  check("position_history_state_versions_check", sql`parser_version > 0 AND revision BETWEEN 0 AND 9007199254740991 AND lease_epoch BETWEEN 0 AND 9007199254740991`),
  check("position_history_state_lease_check", sql`(lease_owner IS NULL) = (lease_expires_at IS NULL)`),
]);

export const positionHistoryTransactions = pgTable("position_history_transactions", {
  positionMint: text("position_mint").notNull(),
  signature: text("signature").notNull(),
  slot: bigint("slot", { mode: "number" }).notNull(),
  blockTime: bigint("block_time", { mode: "number" }),
  status: text("status").$type<"parsed" | "pending" | "failed" | "ignored">().notNull(),
  receipt: jsonb("receipt").$type<Record<string, unknown>>(),
  events: jsonb("events").$type<import("../lib/position-performance-events").PositionCashflowEvent[]>().default([]).notNull(),
  parserVersion: integer("parser_version").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  primaryKey({ columns: [table.positionMint, table.signature], name: "position_history_transactions_pkey" }),
  foreignKey({ columns: [table.positionMint], foreignColumns: [positionHistoryState.positionMint], name: "position_history_transactions_position_fkey" }).onDelete("restrict"),
  index("position_history_transactions_position_slot_idx").on(table.positionMint, table.slot),
  check("position_history_transactions_signature_check", sql`signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$'`),
  check("position_history_transactions_slot_check", sql`slot BETWEEN 0 AND 9007199254740991 AND (block_time IS NULL OR block_time >= 0)`),
  check("position_history_transactions_status_check", sql`status IN ('parsed', 'pending', 'failed', 'ignored') AND parser_version > 0`),
  check("position_history_transactions_receipt_check", sql`receipt IS NULL OR jsonb_typeof(receipt) = 'object'`),
  check("position_history_transactions_events_check", sql`jsonb_typeof(events) = 'array' AND (status <> 'ignored' OR events = '[]'::jsonb)`),
]);

/**
 * Token icon links (no image files) written by the daily rwa-refresh discovery job, one row per token, shared by
 * every pool that holds it (SPCXx is in several pools; Robinhood Chain tokens are not in `rwa_pool_latest`).
 * `image` is already filtered through `ICON_HOSTS` (`trustedIcon`) before the write; the check below only pins https.
 * Solana `address` is the base58 mint; Robinhood Chain `address` is the lowercase 0x ERC-20 address.
 */
export const rwaTokenIcon = pgTable("rwa_token_icon", {
  chain: text("chain").$type<"solana" | "robinhood">().notNull(),
  address: text("address").notNull(),
  image: text("image").notNull(),
  source: text("source").$type<"jupiter" | "raydium" | "dexscreener" | "geckoterminal" | "manual">().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  primaryKey({ columns: [table.chain, table.address], name: "rwa_token_icon_pkey" }),
  check("rwa_token_icon_chain_check", sql`chain IN ('solana', 'robinhood')`),
  check("rwa_token_icon_address_check", sql`(chain = 'solana' AND address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') OR (chain = 'robinhood' AND address ~ '^0x[0-9a-f]{40}$')`),
  check("rwa_token_icon_image_check", sql`image ~ '^https://' AND length(image) <= 1024`),
  check("rwa_token_icon_source_check", sql`source IN ('jupiter', 'raydium', 'dexscreener', 'geckoterminal', 'manual')`),
]);

/**
 * Meteora DLMM pool TVL, once per UTC day (`snapshot_date`): what the Meteora datapi pool endpoint reported at the first
 * APR refresh of that day. Meteora publishes no TVL history, so the daily APR divides each day's fees by that day's row
 * here and falls back to today's TVL for other days. The first write of a day wins (insert, no update).
 */
export const rwaMeteoraTvlDaily = pgTable("rwa_meteora_tvl_daily", {
  poolAddress: text("pool_address").notNull(),
  snapshotDate: date("snapshot_date").notNull(),
  tvlUsd: numeric("tvl_usd", { mode: "number" }).notNull(),
  capturedAt: timestamp("captured_at", { withTimezone: true, mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  primaryKey({ columns: [table.poolAddress, table.snapshotDate], name: "rwa_meteora_tvl_daily_pkey" }),
  check("rwa_meteora_tvl_daily_pool_address_check", sql`pool_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'`),
  check("rwa_meteora_tvl_daily_tvl_usd_check", sql`tvl_usd >= 0`),
]);

/**
 * Deposit-time entry price of a same-stock position deposit, from trades in a reference stock/USDC pool just before it
 * (`stock-entry-price-lookup.ts`). Keyed by the deposit transaction, so Raydium, Orca and Meteora positions share it.
 * Written once per deposit (`ok` or `no_trade`) and never re-fetched; transient RPC failures are not stored. A row with an
 * older `method_version` is ignored on read and replaced on the next write.
 */
export const positionEntryPrices = pgTable("position_entry_prices", {
  depositSignature: text("deposit_signature").notNull(),
  priceMint: text("price_mint").notNull(),
  depositSlot: bigint("deposit_slot", { mode: "number" }).notNull(),
  depositBlockTime: bigint("deposit_block_time", { mode: "number" }).notNull(),
  referencePool: text("reference_pool").notNull(),
  status: text("status").$type<"ok" | "no_trade">().notNull(),
  priceUsd: numeric("price_usd", { mode: "number" }),
  trades: jsonb("trades").$type<import("../lib/stock-entry-price-trades").PoolTrade[]>().default([]).notNull(),
  methodVersion: integer("method_version").notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true, mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  primaryKey({ columns: [table.depositSignature, table.priceMint], name: "position_entry_prices_pkey" }),
  check("position_entry_prices_signature_check", sql`deposit_signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$'`),
  check("position_entry_prices_keys_check", sql`price_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' AND reference_pool ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'`),
  check("position_entry_prices_deposit_check", sql`deposit_slot BETWEEN 0 AND 9007199254740991 AND deposit_block_time >= 0 AND method_version > 0`),
  check("position_entry_prices_status_check", sql`(status = 'ok' AND price_usd IS NOT NULL AND price_usd > 0 AND price_usd < 'Infinity'::numeric) OR (status = 'no_trade' AND price_usd IS NULL)`),
  check("position_entry_prices_trades_check", sql`jsonb_typeof(trades) = 'array' AND jsonb_array_length(trades) <= 3 AND (status = 'ok' OR trades = '[]'::jsonb)`),
]);

export const walletPositions = pgTable("wallet_positions", {
  wallet: text("wallet").notNull(),
  positionMint: text("position_mint").notNull(),
  venue: text("venue").notNull(),
  poolId: text("pool_id").notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true, mode: "string" }),
  closedAt: timestamp("closed_at", { withTimezone: true, mode: "string" }),
  lifetimeFeesUsd: numeric("lifetime_fees_usd", { mode: "number" }),
  lifetimeFeesRaw: jsonb("lifetime_fees_raw").$type<{ mintA: string; amountA: string; mintB: string; amountB: string } | null>(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true, mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  primaryKey({ columns: [table.wallet, table.positionMint], name: "wallet_positions_pkey" }),
  index("wallet_positions_wallet_idx").on(table.wallet),
  index("wallet_positions_closed_idx").on(table.wallet, table.closedAt),
  check("wallet_positions_keys_check", sql`wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' AND position_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' AND pool_id ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'`),
  check("wallet_positions_venue_check", sql`venue IN ('raydium-clmm', 'meteora-dlmm', 'orca-whirlpool', 'byreal')`),
  check("wallet_positions_dates_check", sql`opened_at IS NULL OR closed_at IS NULL OR closed_at >= opened_at`),
  check("wallet_positions_fees_check", sql`lifetime_fees_usd IS NULL OR lifetime_fees_usd >= 0`),
]);

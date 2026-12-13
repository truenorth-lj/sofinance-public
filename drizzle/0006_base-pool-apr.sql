CREATE TABLE IF NOT EXISTS "base_pool_apr_daily" (
	"pool_id" text PRIMARY KEY,
	"payload" jsonb NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "base_pool_apr_daily_pool_id_check" CHECK (pool_id ~ '^0x[0-9a-f]{40}$' OR pool_id ~ '^0x[0-9a-f]{64}$')
);

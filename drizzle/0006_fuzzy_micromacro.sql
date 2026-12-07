CREATE TABLE "wallet_positions" (
	"wallet" text NOT NULL,
	"position_mint" text NOT NULL,
	"venue" text NOT NULL,
	"pool_id" text NOT NULL,
	"opened_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"lifetime_fees_usd" numeric,
	"lifetime_fees_raw" jsonb,
	"first_seen_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "wallet_positions_pkey" PRIMARY KEY("wallet","position_mint"),
	CONSTRAINT "wallet_positions_keys_check" CHECK (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' AND position_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' AND pool_id ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
	CONSTRAINT "wallet_positions_venue_check" CHECK (venue IN ('raydium-clmm', 'meteora-dlmm', 'orca-whirlpool', 'byreal')),
	CONSTRAINT "wallet_positions_dates_check" CHECK (opened_at IS NULL OR closed_at IS NULL OR closed_at >= opened_at),
	CONSTRAINT "wallet_positions_fees_check" CHECK (lifetime_fees_usd IS NULL OR lifetime_fees_usd >= 0)
);
--> statement-breakpoint
CREATE INDEX "wallet_positions_wallet_idx" ON "wallet_positions" USING btree ("wallet");--> statement-breakpoint
CREATE INDEX "wallet_positions_closed_idx" ON "wallet_positions" USING btree ("wallet","closed_at");
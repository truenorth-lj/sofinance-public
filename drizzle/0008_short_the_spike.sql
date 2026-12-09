ALTER TABLE "position_history_state" DROP CONSTRAINT "position_history_state_identity_check";--> statement-breakpoint
ALTER TABLE "position_history_state" ADD COLUMN "wallet" text;--> statement-breakpoint
ALTER TABLE "position_history_state" ADD COLUMN "venue" text;--> statement-breakpoint
ALTER TABLE "position_history_state" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "position_history_state" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "position_history_state_wallet_closed_idx" ON "position_history_state" USING btree (wallet,closed_at);--> statement-breakpoint
ALTER TABLE "position_history_state" ADD CONSTRAINT "position_history_state_program_check" CHECK (program_id ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' AND (venue IS NULL OR (venue = 'raydium-clmm' AND program_id = 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK') OR (venue = 'meteora-dlmm' AND program_id = 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo') OR (venue = 'orca-whirlpool' AND program_id = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc') OR (venue = 'byreal-clmm' AND program_id = 'REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2'))) NOT VALID;--> statement-breakpoint
ALTER TABLE "position_history_state" ADD CONSTRAINT "position_history_state_wallet_check" CHECK (wallet IS NULL OR wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') NOT VALID;--> statement-breakpoint
ALTER TABLE "position_history_state" ADD CONSTRAINT "position_history_state_venue_check" CHECK (venue IS NULL OR venue IN ('raydium-clmm', 'meteora-dlmm', 'orca-whirlpool', 'byreal-clmm')) NOT VALID;--> statement-breakpoint
ALTER TABLE "position_history_state" ADD CONSTRAINT "position_history_state_dates_check" CHECK (opened_at IS NULL OR closed_at IS NULL OR closed_at >= opened_at) NOT VALID;--> statement-breakpoint
ALTER TABLE "position_history_state" ADD CONSTRAINT "position_history_state_identity_check" CHECK (network = 'mainnet-beta' AND position_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$') NOT VALID;--> statement-breakpoint
UPDATE "position_history_state" SET "venue" = 'raydium-clmm' WHERE "venue" IS NULL AND "program_id" = 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK';--> statement-breakpoint
ALTER TABLE "position_history_state" VALIDATE CONSTRAINT "position_history_state_program_check";--> statement-breakpoint
ALTER TABLE "position_history_state" VALIDATE CONSTRAINT "position_history_state_wallet_check";--> statement-breakpoint
ALTER TABLE "position_history_state" VALIDATE CONSTRAINT "position_history_state_venue_check";--> statement-breakpoint
ALTER TABLE "position_history_state" VALIDATE CONSTRAINT "position_history_state_dates_check";--> statement-breakpoint
ALTER TABLE "position_history_state" VALIDATE CONSTRAINT "position_history_state_identity_check";

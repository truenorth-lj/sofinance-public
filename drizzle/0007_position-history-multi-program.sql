-- Expand durable position history from Raydium-only to the four Solana CLMM/DLMM programs.
-- Existing Raydium rows stay valid: the new identity check is a superset, and the
-- transactions.program_id default matches the original Raydium program.
ALTER TABLE "position_history_state" DROP CONSTRAINT IF EXISTS "position_history_state_identity_check";--> statement-breakpoint
ALTER TABLE "position_history_transactions" ADD COLUMN IF NOT EXISTS "program_id" text DEFAULT 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK' NOT NULL;--> statement-breakpoint
UPDATE "position_history_transactions" AS t
SET "program_id" = s."program_id"
FROM "position_history_state" AS s
WHERE t."position_mint" = s."position_mint" AND t."program_id" IS DISTINCT FROM s."program_id";--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'position_history_state_identity_check'
      AND conrelid = 'public.position_history_state'::regclass
  ) THEN
    ALTER TABLE "position_history_state" ADD CONSTRAINT "position_history_state_identity_check" CHECK (network = 'mainnet-beta' AND program_id IN ('CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', 'REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2') AND position_mint ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$');
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'position_history_transactions_program_id_check'
      AND conrelid = 'public.position_history_transactions'::regclass
  ) THEN
    ALTER TABLE "position_history_transactions" ADD CONSTRAINT "position_history_transactions_program_id_check" CHECK (program_id IN ('CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', 'REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2'));
  END IF;
END $$;

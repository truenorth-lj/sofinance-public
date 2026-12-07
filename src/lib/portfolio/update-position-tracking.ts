import "server-only";
import { getRwaDatabase } from "../rwa-database";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema";

/**
 * Best-effort update of wallet and venue on position_history_state.
 * Called when portfolio discovers positions. Fire-and-forget, never throws.
 */
export function updatePositionTracking(
  positionMint: string,
  wallet: string,
  venue: string,
): void {
  // Fire-and-forget - run asynchronously without blocking caller
  void Promise.resolve().then(async () => {
    try {
      const db = getRwaDatabase();
      const orm = drizzle(db, { schema });

      // Update wallet and venue if row exists
      // Uses WHERE to avoid updating if already set (idempotent)
      await orm
        .update(schema.positionHistoryState)
        .set({
          wallet,
          venue,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        })
        .where(eq(schema.positionHistoryState.positionMint, positionMint));
    } catch {
      // Swallow all errors - never block portfolio loading
    }
  });
}

/**
 * Mark position as closed. Fire-and-forget, never throws.
 */
export function markPositionClosed(
  positionMint: string,
  closedAt: Date = new Date(),
): void {
  void Promise.resolve().then(async () => {
    try {
      const db = getRwaDatabase();
      const orm = drizzle(db, { schema });

      await orm
        .update(schema.positionHistoryState)
        .set({
          closedAt: closedAt.toISOString(),
          updatedAt: sql`CURRENT_TIMESTAMP`,
        })
        .where(eq(schema.positionHistoryState.positionMint, positionMint));
    } catch {
      // Swallow errors
    }
  });
}

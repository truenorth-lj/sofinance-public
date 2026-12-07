import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../../db/schema";
import { programIdForVenue } from "@/lib/dex/venue-programs";
import { getRwaDatabase } from "../rwa-database";

const pubkey = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Record the owner and venue on an existing history row. Best-effort: a missing
 * row (closed before this shipped, or history not written yet) is a no-op.
 * Closed rows stay frozen.
 */
export function updatePositionTracking(positionMint: string, wallet: string, venue: string): void {
  const programId = programIdForVenue(venue);
  if (!programId || !pubkey.test(positionMint) || !pubkey.test(wallet)) return;
  void Promise.resolve().then(async () => {
    try {
      const orm = drizzle(getRwaDatabase(), { schema });
      await orm.update(schema.positionHistoryState).set({
        wallet, venue, programId, updatedAt: sql`CURRENT_TIMESTAMP`,
      }).where(and(
        eq(schema.positionHistoryState.positionMint, positionMint),
        isNull(schema.positionHistoryState.closedAt),
      ));
    } catch { /* Portfolio loading must not wait on this write. */ }
  });
}

/** Fill opened_at from the earliest open event once, without touching a closed row. */
export function rememberPositionOpened(positionMint: string, openedAt: Date): void {
  if (!pubkey.test(positionMint) || Number.isNaN(openedAt.getTime())) return;
  const iso = openedAt.toISOString();
  void Promise.resolve().then(async () => {
    try {
      const orm = drizzle(getRwaDatabase(), { schema });
      await orm.update(schema.positionHistoryState).set({
        openedAt: iso, updatedAt: sql`CURRENT_TIMESTAMP`,
      }).where(and(
        eq(schema.positionHistoryState.positionMint, positionMint),
        isNull(schema.positionHistoryState.closedAt),
        isNull(schema.positionHistoryState.openedAt),
      ));
    } catch { /* ignore */ }
  });
}

/** Freeze the row. Later scans must not lease it. */
export function markPositionClosed(positionMint: string, closedAt: Date = new Date(), wallet?: string): void {
  if (!pubkey.test(positionMint) || Number.isNaN(closedAt.getTime())) return;
  if (wallet && !pubkey.test(wallet)) return;
  void Promise.resolve().then(async () => {
    try {
      const orm = drizzle(getRwaDatabase(), { schema });
      await orm.update(schema.positionHistoryState).set({
        closedAt: closedAt.toISOString(),
        ...(wallet ? { wallet: sql`COALESCE(${schema.positionHistoryState.wallet}, ${wallet})` } : {}),
        updatedAt: sql`CURRENT_TIMESTAMP`,
      }).where(and(
        eq(schema.positionHistoryState.positionMint, positionMint),
        isNull(schema.positionHistoryState.closedAt),
      ));
    } catch { /* A close toast must not fail because the history row is missing. */ }
  });
}

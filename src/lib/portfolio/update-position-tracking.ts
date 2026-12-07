import "server-only";
import { and, eq, isNull, or, sql } from "drizzle-orm";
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

/** Freeze the row at the close transaction's block time. Later scans must not lease it. */
export function markPositionClosed(positionMint: string, closedAt: Date, wallet?: string): void {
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

export type PositionCloseTarget = {
  wallet: string | null;
  programId: string;
  positionAccount: string;
  closedAt: string | null;
};

/** The history row a verified close is allowed to update. */
export async function readPositionCloseTarget(positionMint: string): Promise<PositionCloseTarget | null> {
  if (!pubkey.test(positionMint)) return null;
  const orm = drizzle(getRwaDatabase(), { schema });
  const [row] = await orm.select({
    wallet: schema.positionHistoryState.wallet,
    programId: schema.positionHistoryState.programId,
    context: schema.positionHistoryState.context,
    closedAt: schema.positionHistoryState.closedAt,
  }).from(schema.positionHistoryState).where(eq(schema.positionHistoryState.positionMint, positionMint)).limit(1);
  if (!row?.context.positionAccount) return null;
  return {
    wallet: row.wallet, programId: row.programId,
    positionAccount: row.context.positionAccount, closedAt: row.closedAt,
  };
}

/**
 * Set closed_at from a verified transaction. Refuses when the row already names a different
 * wallet, and never replaces that wallet. Returns conflict instead of freezing the row.
 */
export async function recordVerifiedClose(
  positionMint: string, closedAt: Date, wallet: string,
): Promise<"recorded" | "conflict" | "missing"> {
  if (!pubkey.test(positionMint) || !pubkey.test(wallet) || Number.isNaN(closedAt.getTime())) return "missing";
  const orm = drizzle(getRwaDatabase(), { schema });
  const [row] = await orm.select({
    wallet: schema.positionHistoryState.wallet,
    closedAt: schema.positionHistoryState.closedAt,
  }).from(schema.positionHistoryState).where(eq(schema.positionHistoryState.positionMint, positionMint)).limit(1);
  if (!row) return "missing";
  if (row.wallet && row.wallet !== wallet) return "conflict";
  if (row.closedAt) return "recorded";
  const updated = await orm.update(schema.positionHistoryState).set({
    closedAt: closedAt.toISOString(),
    wallet: sql`COALESCE(${schema.positionHistoryState.wallet}, ${wallet})`,
    updatedAt: sql`CURRENT_TIMESTAMP`,
  }).where(and(
    eq(schema.positionHistoryState.positionMint, positionMint),
    isNull(schema.positionHistoryState.closedAt),
    or(isNull(schema.positionHistoryState.wallet), eq(schema.positionHistoryState.wallet, wallet)),
  )).returning({ positionMint: schema.positionHistoryState.positionMint });
  return updated.length ? "recorded" : "conflict";
}

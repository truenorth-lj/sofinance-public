import "server-only";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../../db/schema";
import { getRwaConfig } from "@/lib/config/rwa-env";
import { programIdForVenue } from "@/lib/dex/venue-programs";
import { POSITION_HISTORY_PARSER_VERSION, type PositionContext } from "@/lib/position-history-store-types";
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
        ...(wallet ? { wallet } : {}),
        updatedAt: sql`CURRENT_TIMESTAMP`,
      }).where(and(
        eq(schema.positionHistoryState.positionMint, positionMint),
        isNull(schema.positionHistoryState.closedAt),
        ...(wallet ? [or(isNull(schema.positionHistoryState.wallet), eq(schema.positionHistoryState.wallet, wallet))] : []),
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
 * Set closed_at from a verified close. `wallet` must already be the transaction signer and
 * the close or burn authority. A null owner is filled with that wallet. A different owner
 * is left untouched and reported as a conflict.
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
    wallet,
    updatedAt: sql`CURRENT_TIMESTAMP`,
  }).where(and(
    eq(schema.positionHistoryState.positionMint, positionMint),
    isNull(schema.positionHistoryState.closedAt),
    or(isNull(schema.positionHistoryState.wallet), eq(schema.positionHistoryState.wallet, wallet)),
  )).returning({ positionMint: schema.positionHistoryState.positionMint });
  return updated.length ? "recorded" : "conflict";
}

/**
 * Insert the history row Meteora, Orca and Byreal performance reads were missing, so a later
 * burn can be marked closed. Does not set closed_at: this read only runs while the account exists.
 * An existing closed row is left frozen. A wallet already stored is not replaced.
 */
export async function trackVenuePosition(input: {
  venue: string;
  wallet: string | null;
  context: PositionContext;
  openedAt: Date | null;
}): Promise<void> {
  const programId = programIdForVenue(input.venue);
  const positionMint = input.context.positionMint;
  if (!programId || !pubkey.test(positionMint)) return;
  if (input.wallet && !pubkey.test(input.wallet)) return;
  try {
    if (!getRwaConfig().positionHistoryEnabled) return;
  } catch { return; }
  const openedAt = input.openedAt && !Number.isNaN(input.openedAt.getTime()) ? input.openedAt.toISOString() : null;
  try {
    const orm = drizzle(getRwaDatabase(), { schema });
    await orm.insert(schema.positionHistoryState).values({
      positionMint,
      programId,
      context: input.context,
      parserVersion: POSITION_HISTORY_PARSER_VERSION,
      wallet: input.wallet,
      venue: input.venue,
      openedAt,
    }).onConflictDoUpdate({
      target: schema.positionHistoryState.positionMint,
      set: {
        venue: sql`COALESCE(${schema.positionHistoryState.venue}, ${input.venue})`,
        programId: sql`CASE WHEN ${schema.positionHistoryState.venue} IS NULL THEN ${programId} ELSE ${schema.positionHistoryState.programId} END`,
        wallet: sql`CASE WHEN ${schema.positionHistoryState.wallet} IS NULL THEN ${input.wallet} ELSE ${schema.positionHistoryState.wallet} END`,
        openedAt: sql`COALESCE(${schema.positionHistoryState.openedAt}, ${openedAt})`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      },
      setWhere: isNull(schema.positionHistoryState.closedAt),
    });
  } catch { /* A performance read must not fail because the history row could not be written. */ }
}

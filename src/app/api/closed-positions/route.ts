import { getRwaDatabase } from "@/lib/rwa-database";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { fetchTokenPricesUsd } from "@sofinance/engine/token-prices";
import { getTokenMetadata } from "@sofinance/engine/token-metadata";
import * as schema from "@/db/schema";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { collectedFeesUsd, summarizeClosedPosition, type ClosedFeePrice } from "@/lib/portfolio/closed-position-summary";
import type { PositionCashflowEvent } from "@/lib/position-performance-events";
import type { PositionContext } from "@/lib/position-history-store-types";
import { z } from "zod";
import "server-only";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

const requestSchema = z.object({
  wallet: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
});

export type ClosedPositionData = {
  positionMint: string;
  venue: string;
  poolId: string;
  mintA: string;
  mintB: string;
  symbolA: string | null;
  symbolB: string | null;
  openedAt: string | null;
  closedAt: string | null;
  lifetimeFeesUsd: number | null;
};

/**
 * Closed positions for one wallet: `position_history_state` rows with `closed_at` set.
 * Dates and collected fees come from `position_history_transactions` events.
 *
 * Positions closed before this column existed, and that never had a history row, are not
 * listed. Discovery still shows an emptied account (liquidity 0) until it is burned.
 */
export async function POST(request: Request) {
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE_HEADERS });
  try {
    const { wallet } = requestSchema.parse(await request.json());
    const orm = drizzle(getRwaDatabase(), { schema });
    const rows = await orm.select({
      positionMint: schema.positionHistoryState.positionMint,
      venue: schema.positionHistoryState.venue,
      context: schema.positionHistoryState.context,
      openedAt: schema.positionHistoryState.openedAt,
      closedAt: schema.positionHistoryState.closedAt,
    }).from(schema.positionHistoryState).where(and(
      eq(schema.positionHistoryState.wallet, wallet),
      isNotNull(schema.positionHistoryState.closedAt),
    ));
    if (!rows.length) return json({ closedPositions: [] });

    const mints = rows.map((row) => row.positionMint);
    const transactions = await orm.select({
      positionMint: schema.positionHistoryTransactions.positionMint,
      blockTime: schema.positionHistoryTransactions.blockTime,
      events: schema.positionHistoryTransactions.events,
    }).from(schema.positionHistoryTransactions).where(inArray(schema.positionHistoryTransactions.positionMint, mints));

    const byMint = new Map<string, { blockTime: number | null; events: PositionCashflowEvent[] }[]>();
    for (const transaction of transactions) {
      const list = byMint.get(transaction.positionMint) ?? [];
      list.push({ blockTime: transaction.blockTime, events: transaction.events });
      byMint.set(transaction.positionMint, list);
    }

    const tokenMints = [...new Set(rows.flatMap((row) => [row.context.mintA, row.context.mintB]))];
    const [metadata, prices] = await Promise.all([
      getTokenMetadata(tokenMints).catch(() => ({}) as Record<string, { symbol: string; decimals: number }>),
      fetchTokenPricesUsd(tokenMints).catch(() => new Map()),
    ]);

    const closedPositions: ClosedPositionData[] = rows.map((row) => {
      const context: PositionContext = row.context;
      const summary = summarizeClosedPosition({
        openedAt: row.openedAt, closedAt: row.closedAt, transactions: byMint.get(row.positionMint) ?? [],
      });
      const quote = (mint: string): ClosedFeePrice | null => {
        const price = prices.get(mint);
        return price ? { price: price.price, basis: price.basis === "per-share" ? "per-share" : "per-raw-unit" } : null;
      };
      const metaA = metadata[context.mintA];
      const metaB = metadata[context.mintB];
      const lifetimeFeesUsd = metaA && metaB ? collectedFeesUsd({
        feeA: summary.feesCollectedA, feeB: summary.feesCollectedB,
        decimalsA: metaA.decimals, decimalsB: metaB.decimals,
        priceA: quote(context.mintA), priceB: quote(context.mintB),
      }) : null;
      return {
        positionMint: row.positionMint,
        venue: row.venue || "raydium-clmm",
        poolId: context.poolId,
        mintA: context.mintA,
        mintB: context.mintB,
        symbolA: metaA?.symbol ?? null,
        symbolB: metaB?.symbol ?? null,
        openedAt: summary.openedAt,
        closedAt: summary.closedAt,
        lifetimeFeesUsd,
      };
    });
    return json({ closedPositions });
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: "Invalid request" }, 400);
    // Best-effort: a missing database must not fail the portfolio page.
    return json({ closedPositions: [] });
  }
}

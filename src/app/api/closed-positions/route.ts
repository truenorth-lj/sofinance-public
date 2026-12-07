import { getRwaDatabase } from "@/lib/rwa-database";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq, and, isNotNull } from "drizzle-orm";
import * as schema from "@/db/schema";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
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
  openedAt: string | null;
  closedAt: string | null;
};

/**
 * Returns closed positions for a wallet from position_history_state.
 * A position is considered closed if closedAt is not null.
 */
export async function POST(request: Request) {
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE_HEADERS });

  try {
    const body = await request.json();
    const { wallet } = requestSchema.parse(body);

    const db = getRwaDatabase();
    const orm = drizzle(db, { schema });
    
    const rows = await orm
      .select({
        positionMint: schema.positionHistoryState.positionMint,
        venue: schema.positionHistoryState.venue,
        poolId: schema.positionHistoryState.context,
        openedAt: schema.positionHistoryState.openedAt,
        closedAt: schema.positionHistoryState.closedAt,
      })
      .from(schema.positionHistoryState)
      .where(
        and(
          eq(schema.positionHistoryState.wallet, wallet),
          isNotNull(schema.positionHistoryState.closedAt)
        )
      );

    return json({
      closedPositions: rows.map((row) => ({
        positionMint: row.positionMint,
        venue: row.venue || "raydium-clmm",
        poolId: (row.poolId as { poolId?: string })?.poolId || "",
        openedAt: row.openedAt,
        closedAt: row.closedAt,
      })),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return json({ error: "Invalid request" }, 400);
    }
    return json({ error: "Failed to fetch closed positions" }, 500);
  }
}

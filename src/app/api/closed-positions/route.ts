import { getRwaDatabase } from "@/lib/rwa-database";
import { WalletPositionsStore } from "@/lib/portfolio/wallet-positions-store";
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
  lifetimeFeesUsd: number | null;
};

/**
 * Returns closed positions for a wallet from the wallet_positions table.
 */
export async function POST(request: Request) {
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE_HEADERS });

  try {
    const body = await request.json();
    const { wallet } = requestSchema.parse(body);

    const db = getRwaDatabase();
    const store = new WalletPositionsStore(db);
    const closedPositions = await store.getClosedPositions(wallet);

    return json({
      closedPositions: closedPositions.map((pos) => ({
        positionMint: pos.positionMint,
        venue: pos.venue,
        poolId: pos.poolId,
        openedAt: pos.openedAt,
        closedAt: pos.closedAt,
        lifetimeFeesUsd: pos.lifetimeFeesUsd,
      })),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return json({ error: "Invalid request" }, 400);
    }
    console.error("Failed to fetch closed positions:", error);
    return json({ error: "Failed to fetch closed positions" }, 500);
  }
}

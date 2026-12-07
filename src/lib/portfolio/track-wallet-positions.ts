import "server-only";
import { getRwaDatabase } from "../rwa-database";
import { WalletPositionsStore } from "./wallet-positions-store";

/**
 * Best-effort background tracking of wallet positions.
 * Called after portfolio figures are computed. Never throws.
 * 
 * Records positions when first seen (opened_at remains null until we parse history).
 * Future: Mark as closed when position disappears from discovery.
 */
export async function trackDiscoveredPositions(
  wallet: string,
  positions: Array<{ key: string; poolId: string }>,
): Promise<void> {
  // Fire-and-forget - wrap in Promise to avoid blocking
  void Promise.resolve().then(async () => {
    try {
      const db = getRwaDatabase();
      const store = new WalletPositionsStore(db);

      // Upsert each position - only sets wallet, venue, poolId
      // Does NOT set opened_at/closed_at/fees (those come from history parsing or close events)
      for (const position of positions) {
        try {
          const [venue, positionMint] = position.key.split(":");
          if (!venue || !positionMint) continue;

          await store.upsert({
            wallet,
            positionMint,
            venue,
            poolId: position.poolId,
          });
        } catch {
          // Swallow individual position errors
        }
      }
    } catch {
      // Swallow all errors - never block portfolio loading
    }
  });
}

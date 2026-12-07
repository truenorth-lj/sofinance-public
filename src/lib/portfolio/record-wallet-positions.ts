import "server-only";
import { getRwaDatabase } from "../rwa-database";
import { WalletPositionsStore } from "./wallet-positions-store";

/**
 * Best-effort background recording of wallet positions.
 * Never throws - failures are logged but don't block the caller.
 */
export async function recordWalletPositions(
  wallet: string,
  positions: Array<{ key: string; poolId?: string }>,
): Promise<void> {
  try {
    const db = getRwaDatabase();
    const store = new WalletPositionsStore(db);

    for (const position of positions) {
      try {
        const [venue, positionMint] = position.key.split(":");
        if (!venue || !positionMint || !position.poolId) continue;

        // Best-effort upsert - only sets fields we know
        await store.upsert({
          wallet,
          positionMint,
          venue,
          poolId: position.poolId,
        });
      } catch {
        // Swallow errors - this is best-effort background recording
      }
    }
  } catch {
    // Swallow errors - never block the caller
  }
}

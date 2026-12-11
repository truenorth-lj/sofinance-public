import "@/lib/engine-host";
import "server-only";
import { getMeteoraPositionPerformance } from "@/lib/dex/meteora-dlmm/positions";
import type { NativePositionReader } from "../position-read";
export { positionAccountLooksLikeMeteora as matchesMeteoraPosition, readMeteoraPositionRangeFacts as readMeteoraRange } from "@/lib/dex/meteora-dlmm/positions";
/** Retain this native transport's three-option call; Raydium history refresh does not apply here. */
export const readMeteoraPerformance: NativePositionReader["performance"] = (positionMint, { wallet, maxSignatures, skipPricing }) =>
  getMeteoraPositionPerformance(positionMint, { wallet, maxSignatures, skipPricing });
export { listMeteoraPositions as listMeteoraWalletPositions } from "@/lib/dex/meteora-dlmm/positions";

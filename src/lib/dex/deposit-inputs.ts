import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import type { TokenRef } from "@/lib/unified-positions/model";

/**
 * The non-pool inputs every Solana DEX deposit (open and Add) accepts, shared by the Raydium, Meteora and Orca descriptors
 * so the three offer the same list: USDC, and native SOL (wrapped into the wallet's own wSOL inside the deposit; a pool
 * side that is itself wSOL is kept, the rest swapped through Jupiter).
 */
export const SOLANA_DEPOSIT_EXTRA_INPUTS: readonly TokenRef[] = Object.freeze([
  Object.freeze({ id: USDC_MINT, symbol: "USDC", decimals: 6 }),
  Object.freeze({ id: NATIVE_SOL_MINT, symbol: "SOL", decimals: 9 }),
]);

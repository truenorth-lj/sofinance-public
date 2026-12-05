import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import type { TokenRef } from "@/lib/unified-positions/model";

/**
 * Extra deposit inputs shared by every Solana venue, besides each pool's own two tokens.
 *
 * USDC and USDT are classic SPL. Native SOL is wrapped into the wallet's own wSOL inside
 * the deposit (`nativeSolDepositInstructions`); a pool side that is itself wSOL is kept,
 * and the rest is swapped through Jupiter. The 10 bps fee applies only to swapped legs.
 * The wrap is not a swap and is not charged.
 *
 * Raydium, Meteora, Orca, and Byreal descriptors and their server allowlists all read this
 * list, so the four offer the same set.
 */
export const SOLANA_DEPOSIT_EXTRA_INPUTS: readonly TokenRef[] = Object.freeze([
  Object.freeze({ id: USDC_MINT, symbol: "USDC", decimals: 6 }),
  Object.freeze({ id: USDT_MINT, symbol: "USDT", decimals: 6 }),
  Object.freeze({ id: NATIVE_SOL_MINT, symbol: "SOL", decimals: 9 }),
]);

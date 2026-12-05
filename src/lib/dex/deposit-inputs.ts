import { USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import type { TokenRef } from "@/lib/unified-positions/model";

/**
 * Extra deposit inputs shared by the Solana venues, besides each pool's own two tokens.
 *
 * USDC and USDT are classic SPL. Native SOL is intentionally absent: PR #589 adds it to
 * this same export (`SOLANA_DEPOSIT_EXTRA_INPUTS`) once the owner fee decision lands.
 * Byreal's descriptor and its server allowlist both read this list, so that addition
 * shows up without a second copy of the mints.
 *
 * Merging with #589: keep USDT in this array and take SOL from #589. Byreal still
 * refuses to wrap SOL until `nativeSolDepositAround` in `byreal-clmm/open.server.ts`
 * calls `nativeSolDepositInstructions` from `native-sol-input.ts` (the module #589 adds).
 * Offering SOL from this list before that call is wired fails closed at build time.
 */
export const SOLANA_DEPOSIT_EXTRA_INPUTS: readonly TokenRef[] = Object.freeze([
  Object.freeze({ id: USDC_MINT, symbol: "USDC", decimals: 6 }),
  Object.freeze({ id: USDT_MINT, symbol: "USDT", decimals: 6 }),
]);

/**
 * The shared list, with USDT kept if a later edit of the list (the #589 merge) dropped it.
 * Returns the same array when USDT is already present, so callers can share the reference.
 */
export function depositExtrasIncludingUsdt(extras: readonly TokenRef[] = SOLANA_DEPOSIT_EXTRA_INPUTS): readonly TokenRef[] {
  if (extras.some((token) => token.id === USDT_MINT)) return extras;
  return Object.freeze([...extras, Object.freeze({ id: USDT_MINT, symbol: "USDT", decimals: 6 })]);
}

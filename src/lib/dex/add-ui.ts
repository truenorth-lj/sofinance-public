import { NATIVE_SOL_MINT, SLIPPAGE_BPS } from "@sofinance/engine/ids";
import type { TokenRef } from "@/lib/unified-positions/model";
import type { DexMeta } from "./types";

/** "0.5%(fixed)" from the shared swap slippage constant, so the preview cannot drift from the adapter. */
export const FIXED_SWAP_SLIPPAGE_VALUE = `${(SLIPPAGE_BPS / 100).toFixed(1)}%(fixed)`;

/** Preview row for a Jupiter swap at `SLIPPAGE_BPS`. Each DEX that uses that limit points its `addUi` here. */
export const JUPITER_SWAP_SLIPPAGE_ROW = Object.freeze({
  title: "Jupiter transaction slippage",
  value: FIXED_SWAP_SLIPPAGE_VALUE,
});

/** Word before the position id on the Add transaction card, from the descriptor's cosigner (never a DEX id). */
export function addPositionRefLabel(cosigner: DexMeta["positionCosigner"]): string | null {
  if (cosigner === "nft-mint") return "NFT";
  if (cosigner === "ephemeral-keypair") return "Position";
  return null;
}

/**
 * Tokens an Add accepts, in the order the panel prefers them: pool tokens, then `depositInputs.extra`.
 * A pool's wrapped-SOL side shares the native SOL mint id, but the wallet's native SOL balance is a different asset:
 * it is offered only when the descriptor lists SOL in `extra` (the adapter wraps it). Otherwise a pool token with that
 * id is not an input, so the panel dims SOL instead of sending a deposit the server always refuses.
 */
export function depositInputTokens(
  inputs: DexMeta["depositInputs"],
  position: { tokenA: TokenRef; tokenB: TokenRef },
): TokenRef[] {
  const list: TokenRef[] = [];
  if (inputs.poolTokens) list.push(position.tokenA, position.tokenB);
  for (const token of inputs.extra) if (!list.some((item) => item.id === token.id)) list.push(token);
  const takesNativeSol = inputs.extra.some((token) => token.id === NATIVE_SOL_MINT);
  return takesNativeSol ? list : list.filter((token) => token.id !== NATIVE_SOL_MINT);
}

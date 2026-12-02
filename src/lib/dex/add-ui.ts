import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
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

/** Tokens an Add accepts, in the order the panel prefers them: pool tokens, then `depositInputs.extra`. */
export function depositInputTokens(
  inputs: DexMeta["depositInputs"],
  position: { tokenA: TokenRef; tokenB: TokenRef },
): TokenRef[] {
  const list: TokenRef[] = [];
  if (inputs.poolTokens) list.push(position.tokenA, position.tokenB);
  for (const token of inputs.extra) if (!list.some((item) => item.id === token.id)) list.push(token);
  return list;
}

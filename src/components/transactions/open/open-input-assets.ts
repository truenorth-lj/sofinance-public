/**
 * Which wallet assets an open can take, in what order, and which one the form picks first. Pure: no React, no I/O.
 */
import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { openPositionInputAllowed } from "@sofinance/engine/open-input";
import type { WalletAsset } from "@sofinance/engine/wallet-types";
import { applySolInputPolicy } from "@/lib/sol-input-policy";
import { applySolPoolNativeInputPolicy } from "@/lib/sol-pool-native-input";

export type OpenInputAsset = WalletAsset & { supported: boolean };

/** Supported assets first (eligible, then ineligible). Other wallet tokens stay, but cannot be chosen. */
export function listOpenInputAssets(assets: readonly WalletAsset[], pair: { mintA: string; mintB: string }): OpenInputAsset[] {
  const adjusted = applySolPoolNativeInputPolicy(applySolInputPolicy([...assets]), pair);
  const marked = adjusted.map((item) => {
    const supported = openPositionInputAllowed(item.mint, pair.mintA, pair.mintB);
    return supported ? { ...item, supported: true } : { ...item, supported: false, eligible: false };
  });
  const rank = (item: OpenInputAsset) => item.supported ? (item.eligible ? 0 : 1) : 2;
  return [...marked].sort((a, b) => rank(a) - rank(b));
}

/** The first eligible of USDC, USDT, SOL, then the pool's own tokens; null when the wallet holds none. */
export function pickOpenInput(assets: readonly OpenInputAsset[], pair: { mintA: string; mintB: string }): OpenInputAsset | null {
  const eligible = assets.filter((item) => item.supported && item.eligible);
  const preferred = [USDC_MINT, USDT_MINT, NATIVE_SOL_MINT, pair.mintA, pair.mintB];
  for (const mint of preferred) {
    const found = eligible.find((item) => item.mint === mint);
    if (found) return found;
  }
  return null;
}

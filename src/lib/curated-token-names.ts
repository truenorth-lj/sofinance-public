/**
 * Display names for curated mints whose symbol is shared by another mint (two different "WBTC"). Keyed by mint address,
 * never by symbol: the Wormhole (Portal) wrap and BitGo's native WBTC are different tokens with different issuers and
 * bridges, and pools, deposit options, balances and positions must never treat them as one.
 *
 * DEX-neutral on purpose (no DEX import) so UI code can use it; the literals are pinned to the allowlist constants by
 * `rwa-allowlist.test.ts`.
 */
const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
const WBTC_WORMHOLE = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const WBTC_BITGO_NATIVE = "5XZw2LKTyrfvfiskJ78AMpackRjPcyCif1WhUsPDuVqQ";

export const CURATED_TOKEN_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [CBBTC]: "Coinbase Wrapped BTC",
  [WBTC_WORMHOLE]: "Wrapped BTC (Wormhole)",
  [WBTC_BITGO_NATIVE]: "Wrapped BTC (BitGo native)",
});

/** Token metadata with the curated name applied to every curated mint present (by mint address); other entries pass through. */
export function withCuratedTokenNames<T extends { name: string }>(tokens: Readonly<Record<string, T>>): Record<string, T> {
  const next: Record<string, T> = { ...tokens };
  for (const [mint, name] of Object.entries(CURATED_TOKEN_NAMES)) if (next[mint]) next[mint] = { ...next[mint], name };
  return next;
}

import type { VolumeSource } from "@/lib/range-apr/types";

/**
 * GeckoTerminal attribution for on-chain data (pool metrics, daily OHLCV volume, token metadata,
 * Uniswap v4 market data when that fallback is the source).
 *
 * Wording and link follow https://brand.coingecko.com/resources/attribution-guide (on-chain section):
 * the text next to the official lockup is "On-chain data provided by", and the lockup links to GeckoTerminal.
 * CoinGecko's price-data line is not used: this site does not call the CoinGecko price API.
 *
 * `packages/engine/.../market-data.ts` mirrors `text` + `url` on the univ4 APR payload. Keep them identical;
 * `gecko-attribution.test.ts` locks that.
 */
export const GECKO_TERMINAL_ATTRIBUTION_URL =
  "https://www.geckoterminal.com?utm_source=sofinance&utm_medium=referral";

/** Official lockups from the CoinGecko brand kit (CG-GT Logos), copied unmodified. */
export const GECKO_TERMINAL_LOGO = {
  /** White wordmark + brand purple. For charcoal / canvas surfaces. */
  onDark: "/brand/geckoterminal-lockup-on-dark.svg",
  /** Near-black wordmark + brand purple. For cream surfaces. */
  onLight: "/brand/geckoterminal-lockup-on-light.svg",
} as const;

/** True when a range-APR sample's volume came from GeckoTerminal candles (not Meteora datapi or a DEX 7-day total). */
export function isGeckoTerminalVolume(source: VolumeSource | null | undefined): boolean {
  return source === "geckoterminal-daily";
}

/** True when a ready 7-day APR state was built from GeckoTerminal volume. Snapshot stand-ins omit `volumeSource`. */
export function isGeckoTerminalAprState(state: { status: string; volumeSource?: VolumeSource } | undefined): boolean {
  return state?.status === "ready" && isGeckoTerminalVolume(state.volumeSource);
}

/** True when a daily fee-APR response included a GeckoTerminal OHLCV read (the volume behind those points). */
export function dailySeriesUsesGeckoTerminal(sources: readonly string[] | null | undefined): boolean {
  return (sources ?? []).some((source) => source.includes("geckoterminal.com"));
}

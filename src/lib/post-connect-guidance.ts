import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { CONVERSION_PREVIEW, highestTvlSameStockPool } from "@/lib/flagship-same-stock-pool";
import type { PoolPreviewParams } from "@/lib/pool-preview-params";
import { APP_ROUTES } from "@/lib/public-urls";

export const POST_CONNECT_BANNER_DISMISS_KEY = "sofinance.pools.wallet-connected-banner";
export const POST_CONNECT_PREVIEW_DISMISS_KEY = "sofinance.pools.post-connect-preview";

export type PositionsLoadState = "idle" | "loading" | "ready" | "error";

export type PostConnectGuidance =
  | { kind: "hidden" }
  | { kind: "loading" }
  | { kind: "has-positions"; addPositionKey: string }
  | { kind: "zero-positions"; autoOpenPreview: boolean }
  | { kind: "error" };

export type PostConnectGuidanceInput = {
  connected: boolean;
  loadState: PositionsLoadState;
  activeCount: number;
  addPositionKey: string;
  dismissed: boolean;
  previewDismissed: boolean;
  userOpenedPool: boolean;
  explicitDeepLink: boolean;
};

/**
 * Post-connect next step. Loading never reports zero positions, so the UI cannot flash the empty
 * state or auto-open a preview before the scan finishes. An error is not treated as zero positions.
 */
export function decidePostConnectGuidance(input: PostConnectGuidanceInput): PostConnectGuidance {
  if (!input.connected || input.dismissed) return { kind: "hidden" };
  if (input.loadState === "idle" || input.loadState === "loading") return { kind: "loading" };
  if (input.loadState === "error") return { kind: "error" };
  if (input.activeCount > 0) {
    return { kind: "has-positions", addPositionKey: input.addPositionKey };
  }
  const autoOpenPreview = !input.previewDismissed && !input.userOpenedPool && !input.explicitDeepLink;
  return { kind: "zero-positions", autoOpenPreview };
}

/** Highest-TVL same-stock pool from a live `/pools` list, using the #712 selector. */
export function flagshipPoolFromList(pools: readonly HomepagePool[]): HomepagePool | null {
  const snapshot: HomepagePoolsSnapshot = { pools: [...pools], apr7d: {}, updated: [] };
  return highestTvlSameStockPool(snapshot);
}

/** Conversion preview defaults, unless the URL already named an amount or preset. */
export function postConnectPreviewParams(urlPreview: PoolPreviewParams): PoolPreviewParams {
  if (urlPreview.amount || urlPreview.preset) return urlPreview;
  return { amount: CONVERSION_PREVIEW.amount, preset: CONVERSION_PREVIEW.preset };
}

export function compoundAllHref(): string {
  return `${APP_ROUTES.home}?compoundAll=1`;
}

export function addLiquidityHref(positionKey: string): string {
  return `${APP_ROUTES.home}?position=${encodeURIComponent(positionKey)}&add=1`;
}

export function readSessionFlag(key: string): boolean {
  try { return sessionStorage.getItem(key) === "1"; } catch { return false; }
}

export function writeSessionFlag(key: string): void {
  try { sessionStorage.setItem(key, "1"); } catch { /* ignore quota / private mode */ }
}

"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useHomepageWallet } from "@/components/homepage-wallet";
import { PoolPagePlan } from "@/components/pool-page-plan";
import { useConnectedWalletPositions } from "@/components/use-connected-wallet-positions";
import { useWalletConnectedBannerDismissed, WalletConnectedBanner } from "@/components/unified-pools/wallet-connected-banner";
import type { PublicPoolPageModel } from "@/lib/public-pool-pages";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import {
  decidePostConnectGuidance,
  POST_CONNECT_PREVIEW_DISMISS_KEY,
  postConnectPreviewParams,
  readSessionFlag,
  writeSessionFlag,
} from "@/lib/post-connect-guidance";

/**
 * Post-connect guidance on `/pools/[slug]`. A pool page is already a specific pool, so a zero-position
 * wallet expands this page's preview and does not navigate to the flagship pool.
 */
export function PoolPagePostConnect({ model, preview = EMPTY_POOL_PREVIEW, children }: {
  model: PublicPoolPageModel;
  preview?: PoolPreviewParams;
  children: ReactNode;
}) {
  const wallet = useHomepageWallet();
  const connected = Boolean(wallet.address);
  const positions = useConnectedWalletPositions(wallet.address ?? undefined, connected);
  const bannerDismissed = useWalletConnectedBannerDismissed();
  const [previewDismissed, setPreviewDismissed] = useState(() => readSessionFlag(POST_CONNECT_PREVIEW_DISMISS_KEY));
  const guidance = decidePostConnectGuidance({
    connected,
    loadState: connected ? positions.loadState : "idle",
    activeCount: positions.active.length,
    addPositionKey: positions.active.find((position) => position.poolId === model.pool.poolAddress)?.key
      ?? positions.active[0]?.key
      ?? "",
    dismissed: bannerDismissed,
    previewDismissed,
    userOpenedPool: false,
    // This page is a specific pool: never redirect to the flagship list preview.
    explicitDeepLink: true,
  });
  const expandPreview = connected && positions.loadState === "ready" && positions.active.length === 0
    && !positions.error && !previewDismissed && !bannerDismissed;
  const planPreview = useMemo(
    () => (expandPreview ? postConnectPreviewParams(preview) : preview),
    [expandPreview, preview],
  );
  const onPreviewClosed = useCallback(() => {
    writeSessionFlag(POST_CONNECT_PREVIEW_DISMISS_KEY);
    setPreviewDismissed(true);
  }, []);

  return (
    <>
      <WalletConnectedBanner connected={connected} guidance={guidance} />
      <div className="mt-4 flex flex-wrap items-center gap-3" data-testid="pool-page-actions">
        <PoolPagePlan model={model} preview={planPreview} autoOpen={expandPreview} onPreviewClosed={onPreviewClosed}>
          {children}
        </PoolPagePlan>
      </div>
    </>
  );
}

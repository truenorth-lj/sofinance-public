"use client";

import { useCallback, useMemo, useState } from "react";
import { InkShell } from "../ink";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import type { RhcPoolView } from "../rhc-univ4-open-panel";
import { useWalletConnection } from "../wallet-connection";
import { RhcOpenDialog } from "./rhc-open-dialog";
import { PUBLIC_POOLS_SSR_HEADING } from "@/lib/public-pools-table";
import { UnifiedPoolsPanel, type UnifiedPoolFlags } from "./unified-pools-panel";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { usePoolsCopy } from "@/lib/use-pools-copy";
import { useLocale } from "@/i18n/locale-context";
import { useWalletConnectedBannerDismissed, WalletConnectedBanner } from "./wallet-connected-banner";
import { useConnectedWalletPositions } from "../use-connected-wallet-positions";
import {
  decidePostConnectGuidance,
  POST_CONNECT_PREVIEW_DISMISS_KEY,
  postConnectPreviewParams,
  readSessionFlag,
  writeSessionFlag,
} from "@/lib/post-connect-guidance";

/** Visible page title on /pools; the only h1 on that page. */
export const POOLS_PAGE_TITLE = "Pools";
/** Subline under the title (no card). Same wording as the crawler-table heading. */
export const POOLS_PAGE_SUBLINE = PUBLIC_POOLS_SSR_HEADING;

/**
 * `/pools`, the pools page: Solana and Robinhood Chain pools in one list (`UnifiedPoolsPanel`). The nav has two
 * independent wallets (Solana, EVM). Opening a Solana pool uses the Solana wallet and opens Create position; opening a
 * Robinhood Chain pool opens its dialog on the nav's EVM wallet (asking to connect it when none is connected).
 * `?openPool=<id>` (also where `/app/rhc` and old `/app?openPool=` links land) opens that pool once it is listed.
 * `?calc=<id>` opens the share calculator when that pool supports it; otherwise the param is ignored.
 */
export function PoolsPage({ flags, rhcSigningEnabled, deepLinkPool, deepLinkCalc, initialQuery, preview = EMPTY_POOL_PREVIEW, detailHrefs, snapshotApr }: {
  flags: UnifiedPoolFlags; rhcSigningEnabled: boolean; deepLinkPool?: string; deepLinkCalc?: string; initialQuery?: string;
  preview?: PoolPreviewParams;
  detailHrefs?: Readonly<Record<string, string>>;
  /** The server snapshot's 7-day APR per pool key (see `UnifiedPoolsPanel`). */
  snapshotApr?: Readonly<Record<string, number>>;
}) {
  const { address, connected, restoring, restoreStalled, connect, disconnect } = useWalletConnection();
  const [rhcOpen, setRhcOpen] = useState<RhcPoolView | null>(null);
  const copy = usePoolsCopy();
  const locale = useLocale();
  const positions = useConnectedWalletPositions(address ?? undefined, connected);
  const bannerDismissed = useWalletConnectedBannerDismissed();
  const [previewDismissed, setPreviewDismissed] = useState(() => readSessionFlag(POST_CONNECT_PREVIEW_DISMISS_KEY));
  const [userOpenedPool, setUserOpenedPool] = useState(false);
  const explicitDeepLink = Boolean(deepLinkPool || deepLinkCalc);
  const guidance = decidePostConnectGuidance({
    connected,
    loadState: connected ? positions.loadState : "idle",
    activeCount: positions.active.length,
    addPositionKey: positions.active[0]?.key ?? "",
    dismissed: bannerDismissed,
    previewDismissed,
    userOpenedPool: userOpenedPool || Boolean(rhcOpen),
    explicitDeepLink,
  });
  const autoOpenFlagship = guidance.kind === "zero-positions" && guidance.autoOpenPreview;
  const panelPreview = useMemo(
    () => (autoOpenFlagship ? postConnectPreviewParams(preview) : preview),
    [autoOpenFlagship, preview],
  );
  const onPreviewClosed = useCallback(() => {
    writeSessionFlag(POST_CONNECT_PREVIEW_DISMISS_KEY);
    setPreviewDismissed(true);
  }, []);
  const onUserOpenedPool = useCallback(() => { setUserOpenedPool(true); }, []);

  return <InkShell>
    <SiteHeader wallet={address} connected={connected} restoring={restoring} restoreStalled={restoreStalled} onConnect={connect} onDisconnect={disconnect} />
    <main id="main">
    <div className="mt-5 px-1">
      <h1 className="text-xl font-semibold text-cream sm:text-2xl">{copy.h1}</h1>
      <p className="mt-1 text-sm text-smoke">{copy.heading}</p>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-cream/80">{copy.intro}</p>
    </div>
    <WalletConnectedBanner connected={connected} guidance={guidance} />
    <UnifiedPoolsPanel flags={flags} deepLinkPool={deepLinkPool} deepLinkCalc={deepLinkCalc} initialQuery={initialQuery} preview={panelPreview} detailHrefs={detailHrefs} snapshotApr={snapshotApr} autoOpenFlagship={autoOpenFlagship} onUserOpenedPool={onUserOpenedPool} onPreviewClosed={onPreviewClosed} onOpenRhc={({ pool }) => { setUserOpenedPool(true); setRhcOpen(pool); }} />
    </main>
    {rhcOpen && <RhcOpenDialog pool={rhcOpen} signingEnabled={rhcSigningEnabled} onClose={() => { setRhcOpen(null); onPreviewClosed(); }} />}
    <SiteFooter variant="app" locale={locale} />
  </InkShell>;
}

"use client";

import { useState } from "react";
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
import { WalletConnectedBanner } from "./wallet-connected-banner";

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
  return <InkShell>
    <SiteHeader wallet={address} connected={connected} restoring={restoring} restoreStalled={restoreStalled} onConnect={connect} onDisconnect={disconnect} />
    <main id="main">
    <div className="mt-5 px-1">
      <h1 className="text-xl font-semibold text-cream sm:text-2xl">{copy.h1}</h1>
      <p className="mt-1 text-sm text-smoke">{copy.heading}</p>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-cream/80">{copy.intro}</p>
    </div>
    <WalletConnectedBanner connected={connected} />
    <UnifiedPoolsPanel flags={flags} deepLinkPool={deepLinkPool} deepLinkCalc={deepLinkCalc} initialQuery={initialQuery} preview={preview} detailHrefs={detailHrefs} snapshotApr={snapshotApr} onOpenRhc={({ pool }) => setRhcOpen(pool)} />
    </main>
    {rhcOpen && <RhcOpenDialog pool={rhcOpen} signingEnabled={rhcSigningEnabled} onClose={() => setRhcOpen(null)} />}
    <SiteFooter variant="app" locale={locale} />
  </InkShell>;
}

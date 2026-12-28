"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { useLocale } from "@/i18n/locale-context";
import { localizedHref } from "@/i18n/links";
import { usePoolsCopy } from "@/lib/use-pools-copy";
import {
  addLiquidityHref,
  compoundAllHref,
  POST_CONNECT_BANNER_DISMISS_KEY,
  readSessionFlag,
  writeSessionFlag,
  type PostConnectGuidance,
} from "@/lib/post-connect-guidance";

const listeners = new Set<() => void>();

function emitDismissed() {
  for (const listener of listeners) listener();
}

function subscribeDismissed(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  return () => { listeners.delete(onStoreChange); };
}

function readDismissed(): boolean {
  return readSessionFlag(POST_CONNECT_BANNER_DISMISS_KEY);
}

/** Hide on the server so the first client paint can match, then read sessionStorage. */
function serverDismissed(): boolean {
  return true;
}

export function dismissWalletConnectedBanner() {
  writeSessionFlag(POST_CONNECT_BANNER_DISMISS_KEY);
  emitDismissed();
}

export function useWalletConnectedBannerDismissed(): boolean {
  return useSyncExternalStore(subscribeDismissed, readDismissed, serverDismissed);
}

const actionClass =
  "inline-flex h-9 items-center justify-center rounded-full px-3 text-xs font-semibold outline-none focus-visible:shadow-[0_0_0_2px_var(--color-lilac)]";

/**
 * Shown on /pools and pool pages after a Solana wallet connects. Loading never shows the
 * zero-position copy. With active positions the actions open the existing Compound all and
 * Add liquidity flows. Preview only otherwise: it does not sign.
 */
export function WalletConnectedBanner({ connected, guidance }: {
  connected: boolean;
  guidance?: PostConnectGuidance;
}) {
  const copy = usePoolsCopy();
  const locale = useLocale();
  const dismissed = useWalletConnectedBannerDismissed();
  if (!connected || dismissed) return null;
  const state = guidance ?? { kind: "zero-positions", autoOpenPreview: false };
  if (state.kind === "hidden") return null;

  const message = state.kind === "loading" ? copy.walletConnectedLoading
    : state.kind === "has-positions" ? copy.walletConnectedHasPositions
    : copy.walletConnectedBanner;

  return (
    <div
      role="status"
      data-testid="pools-wallet-connected-banner"
      data-guidance={state.kind}
      className="mt-4 flex flex-col gap-3 rounded-2xl border border-white/12 bg-white/[0.06] px-4 py-3 text-sm text-cream sm:flex-row sm:items-start sm:justify-between"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p>{message}</p>
        {state.kind === "has-positions" ? (
          <div className="flex flex-wrap gap-2">
            <Link
              href={localizedHref(compoundAllHref(), locale)}
              data-testid="pools-wallet-compound-all"
              className={`${actionClass} bg-lemon text-ink hover:bg-[#fff27f]`}
            >
              {copy.walletConnectedCompoundAll}
            </Link>
            <Link
              href={localizedHref(addLiquidityHref(state.addPositionKey), locale)}
              data-testid="pools-wallet-add-liquidity"
              className={`${actionClass} border border-white/30 text-cream hover:border-cream`}
            >
              {copy.walletConnectedAddLiquidity}
            </Link>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        aria-label={copy.walletConnectedDismiss}
        className="self-start rounded-lg p-1 text-cream/70 outline-none hover:bg-white/10 hover:text-cream focus-visible:shadow-[0_0_0_2px_var(--color-lilac)]"
        onClick={dismissWalletConnectedBanner}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

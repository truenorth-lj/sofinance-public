"use client";

import { useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { usePoolsCopy } from "@/lib/use-pools-copy";

const DISMISS_KEY = "sofinance.pools.wallet-connected-banner";
const listeners = new Set<() => void>();

function emitDismissed() {
  for (const listener of listeners) listener();
}

function subscribeDismissed(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  return () => { listeners.delete(onStoreChange); };
}

function readDismissed(): boolean {
  try { return sessionStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
}

/** Hide on the server so the first client paint can match, then read sessionStorage. */
function serverDismissed(): boolean {
  return true;
}

function dismissBanner() {
  try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* ignore quota / private mode */ }
  emitDismissed();
}

/** Shown on /pools after a Solana wallet connects. Preview only: it does not open a pool or sign. */
export function WalletConnectedBanner({ connected }: { connected: boolean }) {
  const copy = usePoolsCopy();
  const dismissed = useSyncExternalStore(subscribeDismissed, readDismissed, serverDismissed);
  if (!connected || dismissed) return null;
  return (
    <div
      role="status"
      data-testid="pools-wallet-connected-banner"
      className="mt-4 flex items-start justify-between gap-3 rounded-2xl border border-white/12 bg-white/[0.06] px-4 py-3 text-sm text-cream"
    >
      <p>{copy.walletConnectedBanner}</p>
      <button
        type="button"
        aria-label={copy.walletConnectedDismiss}
        className="rounded-lg p-1 text-cream/70 outline-none hover:bg-white/10 hover:text-cream focus-visible:shadow-[0_0_0_2px_var(--color-lilac)]"
        onClick={dismissBanner}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

import { useEffect, type Dispatch, type SetStateAction } from "react";
import type { RhcPoolView, WalletBalances } from "@/lib/dex/evm-client";
import { rhcOpenClient } from "./rhc-open-client";
import { rhcErrorMessage, type RhcWallet } from "./rhc-open-model";
import { connectRhcWallet } from "./rhc-open-wallet";

const { readWalletBalances } = rhcOpenClient.exit;

/**
 * Wallet bootstrap for the open panel: auto-connect (or reuse the page's wallet) once per mount, and reload balances
 * whenever the followed shared-session wallet changes.
 */
export function useRhcOpenWalletEffects({ pool, wallet, initialWallet, connectWallet, autoConnect, onWalletChange, setWallet, setError, setBusy, setBalances }: {
  pool: RhcPoolView | null; wallet: RhcWallet | null; initialWallet: RhcWallet | null; connectWallet?: () => Promise<RhcWallet>; autoConnect: boolean;
  onWalletChange?: (wallet: RhcWallet) => void;
  setWallet: Dispatch<SetStateAction<RhcWallet | null>>; setError: Dispatch<SetStateAction<string | null>>;
  setBusy: Dispatch<SetStateAction<boolean>>; setBalances: Dispatch<SetStateAction<WalletBalances | null>>;
}) {
  // Auto-connect once when opened from the pool list; a wallet passed in from the page is reused instead.
  // (Deferred a tick and cancelled on cleanup, so React StrictMode's double mount asks the wallet only once.)
  useEffect(() => {
    if (!pool) return;
    let active = true;
    const tokens = [pool.token0.address, pool.token1.address];
    const loadBalances = (w: Pick<RhcWallet, "provider" | "address">) =>
      readWalletBalances(w.provider, w.address, tokens).then(value => { if (active) setBalances(value); }, () => { if (active) setBalances(null); });
    const timer = window.setTimeout(() => {
      if (initialWallet) { if (!connectWallet) void loadBalances(initialWallet); return; }
      if (!autoConnect) return;
      setError(null); setBusy(true);
      (connectWallet ?? connectRhcWallet)()
        .then((connected) => { if (!active) return; setWallet(connected); onWalletChange?.(connected); void loadBalances(connected); })
        .catch((e: unknown) => { if (active) setError(rhcErrorMessage(e, "Wallet connection failed")); })
        .finally(() => { if (active) setBusy(false); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per mount
  }, []);

  // Following the shared session: a new account (or a nav disconnect) must never show the previous account's balances.
  const followedAddress = connectWallet ? wallet?.address ?? null : undefined;
  useEffect(() => {
    if (followedAddress === undefined || !pool) return;
    // Balances belong to the wallet identity that just changed.
    setBalances(null);
    if (!wallet) return;
    let active = true;
    readWalletBalances(wallet.provider, wallet.address, [pool.token0.address, pool.token1.address])
      .then(value => { if (active) setBalances(value); }, () => { if (active) setBalances(null); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the followed wallet only
  }, [wallet, followedAddress]);
}

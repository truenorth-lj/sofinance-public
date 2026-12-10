import { useEffect, useState } from "react";
import { BALANCES_REFRESH_EVENT } from "@/lib/tx-pipeline";
import type { Balances } from "./registry-open-model";

type WalletAssets = { assets?: { mint: string; kind: string; balance: string }[] };

/** The wallet's SOL (lamports) and token balances from /api/wallet, re-read on every balances-refresh notice; null while unknown. */
export function useWalletBalances(wallet: string | null): Balances | null {
  const [balances, setBalances] = useState<{ wallet: string; value: Balances } | null>(null);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const read = () => void fetch(`/api/wallet?wallet=${encodeURIComponent(wallet)}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() as WalletAssets : null))
      .then((found) => {
        if (!live || !found?.assets) return;
        const byMint: Record<string, string> = {};
        let sol: bigint | null = null;
        for (const asset of found.assets) {
          if (asset.kind === "native") sol = /^\d+$/.test(asset.balance) ? BigInt(asset.balance) : null;
          else byMint[asset.mint] = asset.balance;
        }
        setBalances({ wallet, value: { sol, byMint } });
      })
      .catch(() => { /* balances stay unknown; the server still checks */ });
    read();
    window.addEventListener(BALANCES_REFRESH_EVENT, read);
    return () => { live = false; window.removeEventListener(BALANCES_REFRESH_EVENT, read); };
  }, [wallet]);
  return balances && balances.wallet === wallet ? balances.value : null;
}

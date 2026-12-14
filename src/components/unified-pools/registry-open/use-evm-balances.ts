"use client";

import { useEffect, useState } from "react";
import type { Eip1193Provider } from "@/lib/rhc-wallet/eip1193";
import type { Balances } from "./registry-open-model";

const BALANCE_OF = "0x70a08231";
const ZERO = "0x0000000000000000000000000000000000000000";

/** ERC-20 balances for the open form. ETH uses `eth_getBalance`. Unknown until the first read returns. */
export function useEvmBalances(
  wallet: { address: `0x${string}`; provider: Eip1193Provider } | null,
  tokenIds: readonly string[],
): Balances | null {
  const key = tokenIds.join(",");
  const [balances, setBalances] = useState<{ wallet: string; value: Balances } | null>(null);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const read = async () => {
      const byMint: Record<string, string> = {};
      await Promise.all(tokenIds.map(async (token) => {
        try {
          if (token.toLowerCase() === ZERO) {
            const value = await wallet.provider.request({ method: "eth_getBalance", params: [wallet.address, "latest"] });
            if (typeof value === "string") byMint[token] = BigInt(value).toString();
            return;
          }
          const data = `${BALANCE_OF}${wallet.address.slice(2).padStart(64, "0")}`;
          const value = await wallet.provider.request({ method: "eth_call", params: [{ to: token, data }, "latest"] });
          if (typeof value === "string" && value.startsWith("0x")) byMint[token] = BigInt(value).toString();
        } catch { /* that token stays unknown */ }
      }));
      if (live) setBalances({ wallet: wallet.address, value: { sol: null, byMint } });
    };
    void read();
    return () => { live = false; };
  }, [wallet, key, tokenIds]);
  return balances && wallet && balances.wallet === wallet.address ? balances.value : null;
}

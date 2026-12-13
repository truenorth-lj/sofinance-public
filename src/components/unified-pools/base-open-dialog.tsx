"use client";

import { useEffect, useMemo, useState } from "react";
import { dexDescriptors } from "@/lib/dex/client";
import { sendEvmCalls } from "@/lib/base-clmm/evm-steps-client";
import { BASE_CHAIN_ID } from "@/lib/rhc-wallet/eip1193";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import { useOptionalEvmWalletConnection } from "../evm-wallet-connection";

type Preset = { id: string; lowerUnit: number; upperUnit: number };
type Ranges = { decimals: Record<string, number>; presets: Preset[] };

/** Open a Base pool: the pool's two tokens, plus ETH, WETH, USDC and USDT. */
export function BaseOpenDialog({ pool, onClose }: { pool: UnifiedPool; onClose: () => void }) {
  const evm = useOptionalEvmWalletConnection();
  const descriptor = dexDescriptors.descriptorFor(pool.protocol);
  const [ranges, setRanges] = useState<Ranges | null>(null);
  const [preset, setPreset] = useState("standard");
  const [token, setToken] = useState(pool.mintA);
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tokens = useMemo(() => {
    const list = [
      { id: pool.mintA, symbol: pool.symbolA, decimals: ranges?.decimals[pool.mintA] ?? 18 },
      { id: pool.mintB, symbol: pool.symbolB, decimals: ranges?.decimals[pool.mintB] ?? 18 },
    ];
    for (const extra of descriptor?.meta.depositInputs.extra ?? []) {
      if (!list.some((item) => item.id.toLowerCase() === extra.id.toLowerCase())) list.push({ id: extra.id, symbol: extra.symbol ?? extra.id.slice(0, 6), decimals: extra.decimals });
    }
    return list;
  }, [pool, ranges, descriptor]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/dex/${encodeURIComponent(pool.protocol)}/open-ranges`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ poolId: pool.poolAddress }), signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      setRanges(await response.json() as Ranges);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [pool]);

  const submit = async () => {
    if (!descriptor || !evm) return;
    setBusy(true);
    setStatus(null);
    try {
      const wallet = evm.wallet ?? await evm.connect();
      if (evm.chainId !== BASE_CHAIN_ID) await evm.switchTo(BASE_CHAIN_ID);
      const chosen = tokens.find((item) => item.id === token) ?? tokens[0]!;
      const whole = amount.trim();
      if (!/^\d+(\.\d+)?$/.test(whole)) throw new Error("Enter an amount.");
      const [units, frac = ""] = whole.split(".");
      const raw = `${units}${frac.padEnd(chosen.decimals, "0").slice(0, chosen.decimals)}`.replace(/^0+(?=\d)/, "");
      const body = {
        request: {
          poolId: pool.poolAddress, owner: wallet.address, slippageBps: 50,
          input: { token: chosen.id, amountRaw: raw || "0" },
          range: { kind: "preset", presetId: preset },
        },
      };
      const quoteResponse = await fetch(`/api/dex/${encodeURIComponent(pool.protocol)}/quote-open`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const quote = await quoteResponse.json() as { blockedReason?: string; steps?: number; error?: string };
      if (!quoteResponse.ok || quote.blockedReason) throw new Error(quote.blockedReason || quote.error || "This open could not be prepared.");
      const signatures: string[] = [];
      const steps = quote.steps ?? 1;
      for (let step = 1; step <= steps; step += 1) {
        const response = await fetch(`/api/dex/${encodeURIComponent(pool.protocol)}/open`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...body, step, priorSignatures: signatures }),
        });
        const prepared = await response.json() as { error?: string; done?: boolean; prepared?: { to: `0x${string}`; data: `0x${string}`; value: string; chainId: number } };
        if (!response.ok || !prepared.prepared) throw new Error(prepared.error || "This open could not be prepared.");
        const [hash] = await sendEvmCalls({
          provider: wallet.provider, from: wallet.address, switchTo: evm.switchTo,
          calls: [prepared.prepared],
        });
        signatures.push(hash!);
        if (prepared.done) break;
      }
      setStatus("Position transaction sent.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "This open could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  return <div role="dialog" aria-label={`Open ${pool.pairLabel}`} className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
    <div className="w-full max-w-md rounded-2xl bg-char p-5 text-cream">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Open {pool.pairLabel}</h2>
          <p className="mt-1 text-sm text-smoke">{descriptor?.displayName} on Base. {descriptor?.meta.feeCopy?.open}</p>
        </div>
        <button type="button" onClick={onClose} className="text-sm text-smoke">Close</button>
      </div>
      <label className="mt-4 block text-xs uppercase tracking-wide text-smoke">Range
        <select className="mt-1 w-full rounded-xl bg-white/10 px-3 py-2" value={preset} onChange={(event) => setPreset(event.target.value)}>
          {(ranges?.presets ?? [{ id: "standard", lowerUnit: 0, upperUnit: 0 }]).map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
        </select>
      </label>
      <label className="mt-3 block text-xs uppercase tracking-wide text-smoke">Deposit
        <select className="mt-1 w-full rounded-xl bg-white/10 px-3 py-2" value={token} onChange={(event) => setToken(event.target.value)}>
          {tokens.map((item) => <option key={item.id} value={item.id}>{item.symbol}</option>)}
        </select>
      </label>
      <label className="mt-3 block text-xs uppercase tracking-wide text-smoke">Amount
        <input className="mt-1 w-full rounded-xl bg-white/10 px-3 py-2" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </label>
      {status ? <p className="mt-3 text-sm">{status}</p> : null}
      <button type="button" disabled={busy} onClick={() => { void submit(); }} className="mt-4 w-full rounded-full bg-lemon px-4 py-3 text-sm font-semibold text-ink disabled:opacity-50">
        {busy ? "Waiting for the wallet…" : evm?.wallet ? "Open position" : "Connect EVM wallet"}
      </button>
    </div>
  </div>;
}

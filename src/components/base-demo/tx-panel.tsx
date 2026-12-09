"use client";

import type { AddLiquidityTx } from "@/lib/base-stock/add-liquidity";
import { US_STOCK_LP_MESSAGE } from "@/lib/base-stock/geoblock";
import type { BaseVenue } from "@/lib/base-stock/venues";

function poolTick(tx: AddLiquidityTx): number | null {
  const tick = (tx as AddLiquidityTx & { priceTick?: number | null }).priceTick;
  return typeof tick === "number" ? tick : null;
}

export function TxPanel({
  txBlocked, mode, listedVenue, unsigned, txError, recipient, amount0, amount1, tickLower, tickUpper,
  preparing, signing, signNote, onRecipient, onAmount0, onAmount1, onTickLower, onTickUpper, onPrepare, onSign,
}: {
  txBlocked: boolean;
  mode: "listed" | "hook";
  listedVenue: BaseVenue | null;
  unsigned: AddLiquidityTx | null;
  txError: string | null;
  recipient: string;
  amount0: string;
  amount1: string;
  tickLower: string;
  tickUpper: string;
  preparing: boolean;
  signing: boolean;
  signNote: string | null;
  onRecipient: (value: string) => void;
  onAmount0: (value: string) => void;
  onAmount1: (value: string) => void;
  onTickLower: (value: string) => void;
  onTickUpper: (value: string) => void;
  onPrepare: () => void;
  onSign: () => void;
}) {
  const listedNote = listedVenue === "aerodrome-slipstream"
    ? "Aerodrome Slipstream has no transaction on this page."
    : "This indexed pool does not include its pool key, so no mainnet transaction is shown. Use Uniswap v4 + Stock Hours Hook to prepare an unsigned transaction on Base Sepolia.";
  return (
    <section className="rounded-[24px] border border-white/12 bg-char p-5" aria-label="Unsigned transaction" data-testid="tx-panel">
      <h2 className="font-display text-lg font-bold text-cream">Unsigned transaction</h2>
      {txBlocked ? (
        <p className="mt-4 text-sm text-cream/80" data-testid="tx-blocked" role="status">
          {US_STOCK_LP_MESSAGE}
        </p>
      ) : mode === "listed" ? (
        <p className="mt-4 text-sm text-cream/80" data-testid="listed-tx-note">{listedNote}</p>
      ) : (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onPrepare();
          }}
        >
          <p className="text-sm text-cream/70">
            Base Sepolia test tokens, 18 decimals. 1000000000000000000 is 1 token. Your wallet can sign this.
          </p>
          <label className="flex flex-col gap-1 text-xs text-cream/70">
            Recipient
            <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" value={recipient} onChange={(event) => onRecipient(event.target.value)} data-testid="tx-recipient" />
          </label>
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-xs text-cream/70">
              Amount 0
              <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" value={amount0} onChange={(event) => onAmount0(event.target.value)} data-testid="tx-amount0" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-cream/70">
              Amount 1
              <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" value={amount1} onChange={(event) => onAmount1(event.target.value)} data-testid="tx-amount1" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-cream/70">
              Tick lower
              <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" value={tickLower} onChange={(event) => onTickLower(event.target.value)} data-testid="tx-tick-lower" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-cream/70">
              Tick upper
              <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" value={tickUpper} onChange={(event) => onTickUpper(event.target.value)} data-testid="tx-tick-upper" />
            </label>
          </div>
          <button type="submit" className="w-fit rounded-full border border-white/20 px-4 py-2 text-sm text-cream" disabled={preparing}>
            {preparing ? "Preparing" : "Show unsigned transaction"}
          </button>
        </form>
      )}
      {txError && !txBlocked ? <p className="mt-4 text-sm text-cream/80" role="alert" data-testid="tx-error">{txError}</p> : null}
      {unsigned && !txBlocked ? (
        <div className="mt-4 flex flex-col gap-2 text-sm text-cream/80" data-testid="unsigned-tx">
          <p>{unsigned.summary}</p>
          {poolTick(unsigned) !== null ? <p data-testid="pool-tick">Current pool tick {poolTick(unsigned)}.</p> : null}
          <p className="break-all font-mono text-xs text-cream/60">to {unsigned.to}</p>
          <p className="break-all font-mono text-xs text-cream/60">data {unsigned.data}</p>
          <p>value {unsigned.value} · chain {unsigned.chainId}</p>
          <p>{unsigned.steps.length} unsigned steps. Nothing is signed until you use your wallet.</p>
          {unsigned.signable ? (
            <button type="button" className="mt-2 w-fit rounded-full border border-white/20 px-4 py-2 text-cream" onClick={onSign} disabled={signing} data-testid="sign-testnet">
              {signing ? "Waiting for the wallet" : "Sign on Base Sepolia"}
            </button>
          ) : (
            <p data-testid="mainnet-review">Base mainnet transaction, displayed for review only.</p>
          )}
          {signNote ? <p>{signNote}</p> : null}
        </div>
      ) : null}
    </section>
  );
}

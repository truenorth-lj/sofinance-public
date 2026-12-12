"use client";

import { useMemo } from "react";
import type { AddLiquidityTx } from "@/lib/base-stock/add-liquidity";
import type { ListedPool, RangeSuggestion } from "@/lib/base-stock/types";
import { BaseDemoHeader } from "./base-demo-header";
import { tokensByTvl, type WindowId } from "./base-demo-model";
import { RangePanel } from "./range-panel";
import { StockPicker } from "./stock-picker";
import { TxPanel } from "./tx-panel";
import { VenueComparison } from "./venue-comparison";

export type BaseDemoViewProps = {
  pools: ListedPool[];
  selectedToken: string;
  selectedPoolId: string;
  window: WindowId;
  range: RangeSuggestion | null;
  poolsError: string | null;
  rangeError: string | null;
  loadingPools: boolean;
  loadingRange: boolean;
  customMin: string;
  customMax: string;
  onToken: (token: string) => void;
  onPool: (poolId: string) => void;
  onWindow: (window: WindowId) => void;
  onCustomMin: (value: string) => void;
  onCustomMax: (value: string) => void;
  onCheckRange: () => void;
  txBlocked?: boolean;
  mode?: "listed" | "hook";
  unsigned?: AddLiquidityTx | null;
  txError?: string | null;
  recipient?: string;
  amount0?: string;
  amount1?: string;
  tickLower?: string;
  tickUpper?: string;
  preparing?: boolean;
  signing?: boolean;
  signNote?: string | null;
  onMode?: (mode: "listed" | "hook") => void;
  onRecipient?: (value: string) => void;
  onAmount0?: (value: string) => void;
  onAmount1?: (value: string) => void;
  onTickLower?: (value: string) => void;
  onTickUpper?: (value: string) => void;
  onPrepare?: () => void;
  onSign?: () => void;
};

export function BaseDemoView({
  pools, selectedToken, selectedPoolId, window, range, poolsError, rangeError, loadingPools, loadingRange,
  customMin, customMax, onToken, onPool, onWindow, onCustomMin, onCustomMax, onCheckRange,
  txBlocked = false, mode = "listed", unsigned = null, txError = null, recipient = "", amount0 = "1000000000000000000",
  amount1 = "1000000000000000000", tickLower = "-60", tickUpper = "60", preparing = false, signing = false, signNote = null,
  onMode = () => {}, onRecipient = () => {}, onAmount0 = () => {}, onAmount1 = () => {}, onTickLower = () => {},
  onTickUpper = () => {}, onPrepare = () => {}, onSign = () => {},
}: BaseDemoViewProps) {
  const tokens = useMemo(() => tokensByTvl(pools), [pools]);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6" data-testid="base-demo">
      <BaseDemoHeader />

      {loadingPools ? <p className="text-sm text-cream/70">Reading public pool data.</p> : null}
      {poolsError ? <p className="text-sm text-cream/80" role="alert">{poolsError}</p> : null}

      {tokens.length ? <StockPicker tokens={tokens} selectedToken={selectedToken} onToken={onToken} /> : null}

      <VenueComparison
        pools={pools}
        selectedToken={selectedToken}
        selectedPoolId={selectedPoolId}
        onPool={onPool}
        mode={mode}
        onMode={onMode}
      />

      <RangePanel
        window={window}
        range={range}
        rangeError={rangeError}
        loadingRange={loadingRange}
        customMin={customMin}
        customMax={customMax}
        onWindow={onWindow}
        onCustomMin={onCustomMin}
        onCustomMax={onCustomMax}
        onCheckRange={onCheckRange}
      />

      <TxPanel
        txBlocked={txBlocked}
        mode={mode}
        listedVenue={pools.find((pool) => pool.poolId === selectedPoolId)?.venue ?? null}
        unsigned={unsigned}
        txError={txError}
        recipient={recipient}
        amount0={amount0}
        amount1={amount1}
        tickLower={tickLower}
        tickUpper={tickUpper}
        preparing={preparing}
        signing={signing}
        signNote={signNote}
        onRecipient={onRecipient}
        onAmount0={onAmount0}
        onAmount1={onAmount1}
        onTickLower={onTickLower}
        onTickUpper={onTickUpper}
        onPrepare={onPrepare}
        onSign={onSign}
      />
    </main>
  );
}

"use client";

import { useMemo } from "react";
import type { ListedPool, RangeSuggestion } from "@/lib/base-stock/types";
import { BaseDemoHeader } from "./base-demo-header";
import { tokensByTvl, type WindowId } from "./base-demo-model";
import { RangePanel } from "./range-panel";
import { StockPicker } from "./stock-picker";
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
};

export function BaseDemoView({
  pools, selectedToken, selectedPoolId, window, range, poolsError, rangeError, loadingPools, loadingRange,
  customMin, customMax, onToken, onPool, onWindow, onCustomMin, onCustomMax, onCheckRange,
}: BaseDemoViewProps) {
  const tokens = useMemo(() => tokensByTvl(pools), [pools]);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6" data-testid="base-demo">
      <BaseDemoHeader />

      {loadingPools ? <p className="text-sm text-cream/70">Reading public pool data.</p> : null}
      {poolsError ? <p className="text-sm text-cream/80" role="alert">{poolsError}</p> : null}

      {tokens.length ? <StockPicker tokens={tokens} selectedToken={selectedToken} onToken={onToken} /> : null}

      <VenueComparison pools={pools} selectedToken={selectedToken} selectedPoolId={selectedPoolId} onPool={onPool} />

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
    </main>
  );
}

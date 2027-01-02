import { useEffect, useMemo } from "react";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";
import { smallAmountNarrowRangeHint } from "@/lib/open-range-hint";
import { poolPairLabel } from "@/lib/pool-names";
import { sentenceBalanceLabel } from "@/lib/position-label";
import { readSameAssetContext } from "@/lib/range-apr/same-asset-detection";
import { depositUsd } from "@/lib/range-apr/size-aware";
import { useHourlyCloses } from "@/lib/range-apr/use-hourly-closes";
import { useSameAssetStrategy } from "@/lib/range-apr/use-same-asset-strategy";
import { matchWrapPairShape } from "@/lib/rwa-pairing";
import { formatSolCost } from "@/lib/sol-cost";
import { openPositionStatusCopy } from "@/lib/status-copy";
import { usePoolRangeApr } from "../range-apr/use-pool-range-apr";
import { useDebouncedValue } from "../use-debounced-value";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { useOpenPositionController, type OpenPositionPair } from "../use-open-position-controller";
import { useSolUsdcPrice } from "../use-sol-usdc-price";
import { useTokenMetadata } from "../use-token-metadata";
import {
  openPickerMetadata, quoteCostSummary, quotedTickRange, roundedCapitalUsd, strategyDisplayBands, strategyTickRange,
  typedDepositAmount,
} from "./raydium-open-model";

/**
 * State for the Raydium Create-position modal: the open controller plus the range-APR, same-asset strategy,
 * deposit sizing, quote cost summary, status line and token-picker data the view reads.
 * Hook order matches the pre-split modal.
 */
export function useRaydiumOpen(pair: OpenPositionPair, preview: PoolPreviewParams = EMPTY_POOL_PREVIEW) {
  const locale = useLocale();
  const all = OPEN_COPY[locale];
  const copy = all.raydium;
  const c = useOpenPositionController(pair, preview);
  const solUsdcRate = useSolUsdcPrice();
  const rangeApr = usePoolRangeApr(pair.poolAddress);

  // Detect same-asset pairs from the range-APR UI price (`pool.currentPrice`). `model.currentSqrt` is a float, not a Q64.64 integer.
  const sameAssetContext = useMemo(() => {
    if (rangeApr.status !== "ready" || !rangeApr.data.pool) return null;
    return readSameAssetContext(
      { symbolA: pair.symbolA, symbolB: pair.symbolB, multiplierA: pair.multiplierA, multiplierB: pair.multiplierB },
      rangeApr.data,
    );
  }, [pair.symbolA, pair.symbolB, pair.multiplierA, pair.multiplierB, rangeApr]);
  const sameAssetPair = matchWrapPairShape(pair.symbolA, pair.symbolB).matched;
  const hourly = useHourlyCloses(sameAssetPair ? pair.poolAddress : null, pair.mintA, pair.mintB, sameAssetPair);
  const hourlyCloses = hourly?.closes ?? null;
  const strategy = useSameAssetStrategy(sameAssetContext, c.rangePreset, c.setMinPrice, c.setMaxPrice, c.changeCenterOnParity, hourlyCloses);
  const { rangePreset, setBandTicks } = c;
  useEffect(() => {
    if (rangePreset === "custom" || !strategy.range) {
      setBandTicks(null);
      return;
    }
    setBandTicks({ tickLower: strategy.range.tickLower, tickUpper: strategy.range.tickUpper });
  }, [rangePreset, setBandTicks, strategy.range]);
  const displayBands = strategyDisplayBands(strategy.historicalBands);
  const strategyRange = strategyTickRange(strategy.range, c.rangePreset);
  // Rank ranges for the amount being typed. Re-pricing is local (the payload carries the model), and the
  // value is debounced so the Best button does not flicker on every keystroke.
  const liveCapitalUsd = depositUsd({
    amount: typedDepositAmount(c.amount),
    inputMint: c.inputMint, inputKind: c.inputKind, usdcMint: USDC_MINT, wsolMint: NATIVE_SOL_MINT, solUsd: solUsdcRate,
    mintA: pair.mintA, mintB: pair.mintB, payload: rangeApr.status === "ready" ? rangeApr.data : null,
  });
  const capitalUsd = useDebouncedValue(roundedCapitalUsd(liveCapitalUsd), 400);
  const rangeHint = smallAmountNarrowRangeHint(liveCapitalUsd, c.rangePreset);
  const lamports = (value: string | number | bigint) => formatSolCost(value, solUsdcRate);
  const quote = c.quote;
  const quotedRange = quotedTickRange(quote, c.rangePreset);
  const cost = quoteCostSummary(quote, pair);
  const totalCostHelp = copy.totalCostHelp(cost.totalCostPercent ?? "—", sentenceBalanceLabel(cost.inputSymbol));

  const status = all.reason(openPositionStatusCopy({
    submitStage: c.submitStage,
    openStep: c.openStep,
    quoteLoading: c.quoteLoading,
    hasQuote: Boolean(quote),
    actionBlockedReason: c.actionBlockedReason,
  }));

  const pairLabel = poolPairLabel({ pairLabel: `${pair.wrappedSymbol}/${pair.plainSymbol}` });
  const remoteMetadata = useTokenMetadata(c.inputAssets.map((asset) => asset.mint));
  const metadata = useMemo(() => openPickerMetadata(pair, c.inputAssets, remoteMetadata), [pair, c.inputAssets, remoteMetadata]);
  const unsupportedMints = useMemo(
    () => new Set(c.inputAssets.filter((asset) => !asset.supported).map((asset) => asset.mint)),
    [c.inputAssets],
  );
  const pickerAssets = useMemo(
    () => c.inputAssets.map((asset) => (asset.reason ? { ...asset, reason: all.reason(asset.reason) } : asset)),
    [c.inputAssets, all],
  );

  return {
    all, copy, controller: c, rangeApr, sameAssetContext, strategy, displayBands, strategyRange, capitalUsd, rangeHint,
    hourlyClosesNote: hourly?.note ?? null,
    lamports, quote, quotedRange, cost, totalCostHelp, status, pairLabel, metadata, unsupportedMints, pickerAssets,
  };
}

export type RaydiumOpenState = ReturnType<typeof useRaydiumOpen>;

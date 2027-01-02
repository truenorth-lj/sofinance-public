import { useMemo } from "react";
import type { DexDescriptor } from "@/lib/dex/client";
import { readSameAssetContext } from "@/lib/range-apr/same-asset-detection";
import { useHourlyCloses } from "@/lib/range-apr/use-hourly-closes";
import { useSameAssetStrategy } from "@/lib/range-apr/use-same-asset-strategy";
import type { PoolRangeAprPayload, RangeAprPresetId } from "@/lib/range-apr/types";
import { matchWrapPairShape } from "@/lib/rwa-pairing";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import { coverageByWidthFor, displayBandsFor, headlineRangeFor, sameAssetOpenUnits } from "./same-asset-bands";

/**
 * Same-asset range state of the open modal. Same-asset presets need the range-APR UI price, not the open-ranges quote
 * and not `model.currentSqrt` (a float; BN throws on it). The open request takes `strategyUnits`; the picker
 * takes the strategy, coverage, display bands and headline range.
 */
export function useSameAssetRange(pool: UnifiedPool, descriptor: DexDescriptor, apr: PoolRangeAprPayload | Error | null,
  presetId: RangeAprPresetId | undefined, quotedWidth: RangeAprPresetId) {
  const sameAssetContext = useMemo(() => {
    if (!apr || apr instanceof Error || !apr.pool) return null;
    return readSameAssetContext(
      { symbolA: pool.symbolA, symbolB: pool.symbolB, multiplierA: pool.multiplierA, multiplierB: pool.multiplierB },
      apr,
    );
  }, [pool.symbolA, pool.symbolB, pool.multiplierA, pool.multiplierB, apr]);
  const sameAssetPair = matchWrapPairShape(pool.symbolA, pool.symbolB).matched;
  const hourly = useHourlyCloses(sameAssetPair ? pool.poolAddress : null, pool.mintA, pool.mintB, sameAssetPair);
  const hourlyCloses = hourly?.closes ?? null;
  const strategy = useSameAssetStrategy(sameAssetContext, quotedWidth, () => {}, () => {}, undefined, hourlyCloses);
  const strategyUnits = sameAssetOpenUnits(descriptor.meta, strategy, sameAssetContext, presetId);
  const coverageByWidth = coverageByWidthFor(descriptor.meta, strategy, sameAssetContext);
  const displayBands = displayBandsFor(descriptor.meta, strategy, sameAssetContext);
  const headlineRange = headlineRangeFor(descriptor.meta.rangeUnit, strategyUnits, sameAssetContext);
  return { sameAssetContext, strategy, strategyUnits, coverageByWidth, displayBands, headlineRange, hourlyClosesNote: hourly?.note ?? null };
}

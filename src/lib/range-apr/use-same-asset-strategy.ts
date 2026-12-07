import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OpenRangePreset } from "@sofinance/engine/open-range-presets";
import {
  defaultSameAssetStrategy, sameAssetRangeFor,
  type SameAssetBand, type SameAssetPairContext, type SameAssetPresetStrategy,
} from "./same-asset-presets";

export type { SameAssetPresetStrategy };

/**
 * Owns the same-asset strategy for an open form.
 * The highlight is the user's pick, or the premium default until they pick. A premium that arrives
 * after the first render updates that default. The matching band is pushed to the price fields, and
 * the fair-price checkbox is on only for 1:1-centred.
 */
export function useSameAssetStrategy(
  sameAssetContext: SameAssetPairContext | null | undefined,
  selected: OpenRangePreset | string,
  onMinPrice: (value: string) => void,
  onMaxPrice: (value: string) => void,
  onCenterOnFair?: (checked: boolean) => void,
) {
  const [chosen, setChosen] = useState<SameAssetPresetStrategy | null>(null);
  const strategy: SameAssetPresetStrategy = chosen
    ?? (sameAssetContext ? defaultSameAssetStrategy(sameAssetContext.premiumBps) : "cover-both");
  const range = useMemo((): SameAssetBand | null => {
    if (!sameAssetContext || selected === "custom") return null;
    return sameAssetRangeFor(sameAssetContext, strategy, selected);
  }, [sameAssetContext, strategy, selected]);

  const applyStrategy = useCallback((next: SameAssetPresetStrategy) => {
    setChosen(next);
  }, []);

  const applied = useRef("");
  useEffect(() => {
    if (!range) return;
    const key = `${strategy}|${selected}|${range.tickLower}|${range.tickUpper}|${range.priceLower}|${range.priceUpper}`;
    if (applied.current === key) return;
    applied.current = key;
    onMinPrice(range.priceLower.toString());
    onMaxPrice(range.priceUpper.toString());
    onCenterOnFair?.(strategy === "fair-centered");
  }, [range, strategy, selected, onMinPrice, onMaxPrice, onCenterOnFair]);

  return { sameAssetStrategy: strategy, applyStrategy, range, centerOnFair: strategy === "fair-centered" };
}

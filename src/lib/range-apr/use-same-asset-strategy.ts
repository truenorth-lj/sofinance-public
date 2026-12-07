import { useState, useMemo, useCallback } from "react";
import type { OpenRangePreset } from "@sofinance/engine/open-range-presets";
import { defaultSameAssetStrategy, generateSameAssetPresets, type SameAssetPairContext, type SameAssetPresetStrategy } from "./same-asset-presets";

/**
 * Hook for same-asset strategy selection and preset generation.
 * Handles strategy state and applies selected strategy to generate range presets.
 * 
 * This hook bridges the venue-agnostic context from src/lib to UI components,
 * keeping the UI layer free of direct imports from same-asset-presets.
 */
export function useSameAssetStrategy(
  sameAssetContext: SameAssetPairContext | null | undefined | { marketPriceBPerA: number; premiumBps: number; tickSpacing: number },
  selected: OpenRangePreset,
  onMinPrice: (value: string) => void,
  onMaxPrice: (value: string) => void,
) {
  // Compute default strategy from premium - stable reference  
  const defaultStrategy = useMemo(() => {
    const strategy = sameAssetContext ? defaultSameAssetStrategy(sameAssetContext.premiumBps) : "cover-both";
    return strategy;
  }, [sameAssetContext]);

  // User-selected strategy state - initialize lazily to avoid stale closure
  const [sameAssetStrategy, setSameAssetStrategy] = useState<SameAssetPresetStrategy>(() => defaultStrategy);

  // Apply selected strategy to generate and set range prices
  const applyStrategy = useCallback((strategy: SameAssetPresetStrategy) => {
    if (!sameAssetContext || selected === "custom") return;
    
    // Cast to full type since we know it has all required fields at runtime
    const presets = generateSameAssetPresets(sameAssetContext as SameAssetPairContext, strategy);
    const range = presets[selected as keyof typeof presets];
    if (!range) return;
    
    onMinPrice(range.priceLower.toString());
    onMaxPrice(range.priceUpper.toString());
  }, [sameAssetContext, selected, onMinPrice, onMaxPrice]);

  // Handler for strategy button clicks
  const handleStrategyChange = useCallback((strategy: SameAssetPresetStrategy) => {
    setSameAssetStrategy(strategy);
    applyStrategy(strategy);
  }, [applyStrategy]);

  return {
    sameAssetStrategy,
    handleStrategyChange,
    applyStrategy,
  };
}

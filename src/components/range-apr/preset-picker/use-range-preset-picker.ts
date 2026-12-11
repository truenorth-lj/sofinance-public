import { useEffect, useMemo } from "react";
import type { Locale } from "@/i18n/config";
import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";
import { historicalStrategyCopy } from "@/lib/range-apr/historical-strategy-copy";
import { useSameAssetStrategy } from "@/lib/range-apr/use-same-asset-strategy";
import {
  pickerDetails, pickerEstimates, pricedPickerPayload,
  type HistoryCopy, type PickerCopy, type PickerDetails, type PickerEstimates, type RangePresetPickerProps, type SameAssetPresetStrategy,
} from "./range-preset-picker-model";

type RangePresetPickerState = PickerEstimates & PickerDetails & {
  locale: Locale;
  copy: PickerCopy;
  historyCopy: HistoryCopy;
  /** The re-priced payload the headline is sized from (null while loading / on error). */
  sized: ReturnType<typeof pricedPickerPayload>;
  sameAssetStrategy: SameAssetPresetStrategy | undefined;
  handleStrategyChange: (strategy: SameAssetPresetStrategy) => void;
  unavailable: NonNullable<RangePresetPickerProps["unavailable"]>;
};

/**
 * State for the range preset picker: re-prices the served payload, falls back to Best when a venue cap hides the
 * selection, and owns the same-asset strategy unless the parent passes `applyStrategy`.
 */
export function useRangePresetPicker(props: RangePresetPickerProps): RangePresetPickerState {
  const {
    presets, selected, onSelect, minPrice, maxPrice, onMinPrice, onMaxPrice, apr, quotedRange, capitalUsd,
    unavailable = {}, sameAssetContext, sameAssetStrategy: controlledStrategy, applyStrategy, displayBands, strategyRange,
  } = props;
  const locale = useLocale();
  const copy = OPEN_COPY[locale].picker;
  const historyCopy = historicalStrategyCopy(locale);
  const served = apr.status === "ready" ? apr.data : null;
  const data = useMemo(() => pricedPickerPayload(served, capitalUsd, unavailable), [served, capitalUsd, unavailable]);
  const estimates = pickerEstimates({ data, presets, selected, minPrice, maxPrice, capitalUsd, quotedRange, strategyRange });
  const { hiddenSelection } = estimates;
  const bestId = estimates.best?.id;
  useEffect(() => {
    if (hiddenSelection && bestId) onSelect(bestId);
  }, [hiddenSelection, bestId, onSelect]);
  // The parent owns the strategy when it passes applyStrategy (one highlight, one request).
  // Otherwise this picker applies the default on mount, including a premium that arrives later.
  const owned = useSameAssetStrategy(applyStrategy ? null : sameAssetContext as Parameters<typeof useSameAssetStrategy>[0], selected, onMinPrice, onMaxPrice);
  const sameAssetStrategy = controlledStrategy ?? owned.sameAssetStrategy;
  const handleStrategyChange = applyStrategy ?? owned.applyStrategy;
  const details = pickerDetails({
    data, presets, selected, sameAssetStrategy, sameAssetContext, displayBands, unavailable, estimates, copy, historyCopy,
  });
  return {
    ...estimates, ...details, locale, copy, historyCopy, sized: data, sameAssetStrategy, handleStrategyChange, unavailable,
  };
}

"use client";

import { PerformanceResultsSection } from "./position-performance/performance-results-section";
import { PositionPickerSection } from "./position-performance/position-picker-section";
import type { PerformanceResultHandler } from "./position-performance/position-performance-model";
import { usePositionPerformance } from "./position-performance/use-position-performance";

export function PositionPerformancePanel({
  initialMint = "",
  initialWallet = "",
  previewPoolId = "",
  embedded = false,
  selectedMint,
  onResult,
  showStockPerformance = true,
}: {
  initialMint?: string;
  initialWallet?: string;
  previewPoolId?: string;
  embedded?: boolean;
  showStockPerformance?: boolean;
  selectedMint?: string;
  /** A read finished (report null on failure), so the all-stocks overview need not read this position again. */
  onResult?: PerformanceResultHandler;
}) {
  const performance = usePositionPerformance({ initialMint, initialWallet, embedded, selectedMint, onResult });
  const { connectedAddress, data, error, loading } = performance;
  const onLoad = () => void performance.load();

  return (
    <>
    {!embedded && <PositionPickerSection
      connectedAddress={connectedAddress}
      connect={performance.connect}
      positionMint={performance.positionMint}
      listedPositions={performance.listedPositions}
      positionsStatus={performance.positionsStatus}
      positionMetadata={performance.positionMetadata}
      data={data}
      error={error}
      loading={loading}
      autoLoadSharedPosition={performance.autoLoadSharedPosition}
      onChangePosition={performance.changePositionMint}
      onLoad={onLoad}
    />}

    {(embedded || data || previewPoolId) && <PerformanceResultsSection
      embedded={embedded}
      showStockPerformance={showStockPerformance}
      previewPoolId={previewPoolId}
      connectedAddress={connectedAddress}
      data={data}
      error={error}
      loading={loading}
      loadingRemaining={performance.loadingRemaining}
      autoLoadSharedPosition={performance.autoLoadSharedPosition}
      positionMetadata={performance.positionMetadata}
      onLoad={onLoad}
    />}
    </>
  );
}

import { LoaderCircle } from "lucide-react";
import { PerformancePoolChart, PerformanceSummary, type PerformanceResponse } from "../position-performance-summary";
import type { useTokenMetadata } from "../use-token-metadata";

/**
 * The results card: the loading / empty / error states of the embedded panel, the performance summary of the loaded
 * position, and the pool's daily APR chart.
 */
export function PerformanceResultsSection({
  embedded,
  showStockPerformance,
  previewPoolId,
  connectedAddress,
  data,
  error,
  loading,
  loadingRemaining,
  autoLoadSharedPosition,
  positionMetadata,
  onLoad,
}: {
  embedded: boolean;
  showStockPerformance: boolean;
  previewPoolId: string;
  connectedAddress: string | undefined;
  data: PerformanceResponse | null;
  error: string | null;
  loading: boolean;
  loadingRemaining: boolean;
  autoLoadSharedPosition: boolean;
  positionMetadata: ReturnType<typeof useTokenMetadata>;
  onLoad: () => void;
}) {
  return (
    <section aria-label={showStockPerformance ? "Performance results" : "Position details"} className="rounded-[28px] border border-white/12 bg-char p-5 sm:p-7 lg:col-span-12">
      <h3 className="mb-5 text-base font-semibold text-cream">{showStockPerformance ? "Performance results" : "Position details"}</h3>
      {embedded && !data && !error && (
        autoLoadSharedPosition ? <div role="status" className="flex items-center gap-2 text-sm text-smoke">
          <LoaderCircle className="h-4 w-4 animate-spin" />Loading performance…
        </div> : <p className="text-sm text-smoke">{connectedAddress ? "Select a position above to view performance." : "Connect your wallet above to view performance."}</p>
      )}
      {embedded && error && <div className="space-y-3">
        <p role="alert" className="rounded-2xl border border-white/20 bg-white/[0.04] px-3 py-2 text-sm text-cream/80">{error}</p>
        <button type="button" onClick={onLoad} disabled={loading}
          className="inline-flex items-center gap-2 rounded-full bg-lemon px-5 py-3 text-sm font-semibold text-ink disabled:opacity-40">
          {loading && <LoaderCircle className="h-4 w-4 animate-spin" />}Retry performance
        </button>
      </div>}

      {data && <PerformanceSummary data={data} embedded={embedded} metadata={positionMetadata} showStockPerformance={showStockPerformance}
        loadingRemaining={loadingRemaining} onLoadRemaining={onLoad} />}

      {(data?.poolId || previewPoolId) && <PerformancePoolChart poolId={data?.poolId || previewPoolId} data={data} />}
    </section>
  );
}

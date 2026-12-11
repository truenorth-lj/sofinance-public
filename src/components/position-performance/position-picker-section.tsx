import { ArrowUpRight, LoaderCircle, Search } from "lucide-react";
import { APP_ROUTES } from "@/lib/public-urls";
import type { ListedPosition } from "@/lib/position-performance-form";
import { ConnectWalletPrompt } from "../connect-wallet-prompt";
import { PositionSelect } from "../position-select";
import type { useTokenMetadata } from "../use-token-metadata";
import { positionSelectPlaceholder, type PositionsStatus } from "./position-performance-model";

/**
 * "Step 1 · Select a position" card of the standalone (not embedded) performance panel: the connected wallet's
 * position select or a connect prompt, the no-positions note, and the Compute performance step.
 */
export function PositionPickerSection({
  connectedAddress,
  connect,
  positionMint,
  listedPositions,
  positionsStatus,
  positionMetadata,
  data,
  error,
  loading,
  autoLoadSharedPosition,
  onChangePosition,
  onLoad,
}: {
  connectedAddress: string | undefined;
  connect: () => void;
  positionMint: string;
  listedPositions: ListedPosition[];
  positionsStatus: PositionsStatus;
  positionMetadata: ReturnType<typeof useTokenMetadata>;
  data: unknown;
  error: string | null;
  loading: boolean;
  autoLoadSharedPosition: boolean;
  onChangePosition: (value: string) => void;
  onLoad: () => void;
}) {
  return (
    <section className="rounded-[28px] border border-white/12 bg-char p-5 sm:p-7 lg:col-span-5" aria-labelledby="perf-heading">
      <h2 id="perf-heading" className="text-base font-semibold text-cream">
        Step 1 · Select a position
      </h2>

      <div className="mt-4 space-y-3">
        {connectedAddress && (
          <PositionSelect
            id="perf-position"
            label="Connected wallet positions"
            value={listedPositions.some((item) => item.positionMint === positionMint) ? positionMint : ""}
            disabled={positionsStatus !== "ready" || listedPositions.length === 0}
            onChange={(next) => {
              if (next) onChangePosition(next);
            }}
            positions={listedPositions}
            metadata={positionMetadata}
            placeholder={positionSelectPlaceholder(positionsStatus, listedPositions.length)}
          />
        )}
        {!connectedAddress && <ConnectWalletPrompt onConnect={connect} />}
        {positionsStatus === "ready" && listedPositions.length === 0 && <div role="status" className="rounded-2xl border border-white/12 bg-white/[0.03] p-4">
          <p className="font-medium text-cream/90">No positions found in this wallet</p>
          <p className="mt-1 text-xs leading-5 text-smoke">Explore pools and open a position to start tracking performance.</p>
          <a href={APP_ROUTES.rwaPairs} className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/20 px-4 py-2 text-sm font-semibold text-cream hover:bg-white/10">Explore pools <ArrowUpRight className="h-4 w-4" /></a>
        </div>}
        {autoLoadSharedPosition && !error ? (
          (!data || loading) && <div role="status" className="flex items-center gap-2 border-t border-white/10 pt-5 text-sm text-smoke">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            Loading performance…
          </div>
        ) : <div className="border-t border-white/10 pt-5">
          <h3 className="text-base font-semibold text-cream">Step 2 · Compute performance</h3>
          <p className="mb-3 mt-1 text-xs leading-5 text-smoke">Calculate returns and fees for the selected position.</p>
          <button
            type="button"
            onClick={onLoad}
            disabled={loading || !positionMint.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-lemon px-5 py-3 text-sm font-semibold text-ink transition-colors hover:bg-[#fff27f] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {autoLoadSharedPosition ? "Retry performance" : "Compute performance"}
          </button>
        </div>}
      </div>

      {error && (
        <p className="mt-4 rounded-2xl border border-white/20 bg-white/[0.04] px-3 py-2 text-sm text-cream/80" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

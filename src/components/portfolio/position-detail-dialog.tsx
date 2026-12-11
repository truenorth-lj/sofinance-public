import type { DexDescriptor } from "@/lib/dex/client";
import { shortAddress } from "@/lib/format/address";
import type { SourceCapabilities, UnifiedPosition } from "@/lib/unified-positions/model";
import { CLOSED_LABEL, isClosed } from "@/lib/unified-positions/rows";
import { PositionPerformancePanel } from "../position-performance-panel";
import type { ExternalPositions } from "../unified-positions/external-positions";
import { RegistryPerformancePanel } from "../unified-positions/registry-performance";
import { UnavailableTool } from "../unified-positions/unavailable-tool";
import { ActionDialog } from "./action-dialog";
import type { PortfolioRow } from "./portfolio-rows";

/**
 * A position's Performance detail (the row click). Read-only: the inline Solana source reads by mint (held or not), a
 * registry DEX through its own panel, the other chain through its header and details.
 */
export function PositionDetailDialog({ onClose, row, item, noActionReason, detailMint, foreign, registry, external, initialWallet, previewPoolId }: {
  onClose: () => void;
  row: PortfolioRow | undefined;
  item: UnifiedPosition | null;
  /** Why a row with no operation buttons has none (it was a greyed tab before LJ 11/14). */
  noActionReason: string | null;
  /** The inline Solana source's mint (`""`: a pool-only link), or null for another source. */
  detailMint: string | null;
  /** The linked inline position is not held by the connected wallet. */
  foreign: boolean;
  registry: { descriptor: DexDescriptor; capabilities: SourceCapabilities } | null;
  external?: ExternalPositions;
  initialWallet: string;
  previewPoolId: string;
}) {
  return <ActionDialog open onClose={onClose} title={row?.title ?? "Position performance"} testId="performance-popup" size="lg">
    {row?.subtitle ? <p className="mt-1 text-xs text-smoke">{row.subtitle}</p> : null}
    {item && isClosed(item) && <p className="mt-3 w-fit rounded-full border border-white/20 px-2.5 py-1 text-xs font-semibold text-smoke" data-testid="position-closed">{CLOSED_LABEL}: no liquidity left</p>}
    {noActionReason && <UnavailableTool id="detail-unavailable" reason={noActionReason} />}
    <div id="performance-view" className="mt-3 space-y-3">
      {foreign && <p role="status" className="rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-3 text-xs leading-5 text-smoke">
        Showing the linked position {shortAddress(detailMint!)}. It is not held by the connected wallet, so only public data is shown.
      </p>}
      {detailMint !== null ? <PositionPerformancePanel key={detailMint} embedded selectedMint={detailMint} initialWallet={initialWallet} previewPoolId={previewPoolId} />
        : item && registry ? registry.capabilities.performance.supported
          ? <RegistryPerformancePanel key={item.key} position={item} descriptor={registry.descriptor} />
          : <UnavailableTool id="performance-unavailable" reason={registry.capabilities.performance.reason} />
        : item && external && item.chain === external.chain ? <>{external.header(item)}<div className="mt-3 space-y-1 text-xs text-smoke">{external.details(item)}</div></>
        : <p role="status" className="text-sm text-smoke">Loading position…</p>}
    </div>
  </ActionDialog>;
}

import type { ReactNode } from "react";
import { APP_ROUTES } from "@/lib/public-urls";

/** The All positions card: its rows, or the one empty state, a loading line, and the scan errors under it. */
export function AllPositionsSection({ showEmpty, connected, restoring, onConnect, rows, discoveryFailed, hasLastList, registryLoadingNames, registryErrors, externalStatus }: {
  showEmpty: boolean;
  connected: boolean;
  restoring?: boolean;
  onConnect: () => void;
  /** The position list, or null while there is no position to list. */
  rows: ReactNode | null;
  /** The last wallet scan failed. */
  discoveryFailed: boolean;
  /** A previous scan's list is still shown. */
  hasLastList: boolean;
  registryLoadingNames: readonly string[];
  registryErrors: readonly string[];
  /** The other chain's status line (wallet, scan status, wrong-network prompt). */
  externalStatus?: ReactNode;
}) {
  return <section aria-labelledby="all-positions-heading" className="mt-3 rounded-[28px] border border-white/12 bg-char p-5 sm:p-7">
    <h2 id="all-positions-heading" className="mb-5 text-base font-semibold text-cream">All positions</h2>
    {showEmpty ? <PositionsEmptyState connected={connected} restoring={restoring} onConnect={onConnect} />
      : rows ? <div>{rows}</div>
      : discoveryFailed ? null
      : <p role="status" className="text-sm text-smoke">Loading positions…</p>}
    {discoveryFailed ? <p role="alert" data-testid="raydium-positions-error" className="mt-2 text-xs text-cream/80">{hasLastList
      ? "Couldn't refresh positions. Showing the last list."
      : "Couldn't load positions. Refresh to retry."}</p> : null}
    {registryLoadingNames.length ? <p role="status" className="mt-2 text-xs text-smoke" data-testid="registry-positions-loading">Loading {registryLoadingNames.join(", ")} positions…</p> : null}
    {registryErrors.map((message) => <p key={message} role="alert" className="mt-2 text-xs text-cream/80" data-testid="registry-positions-error">{message}</p>)}
    {externalStatus}
  </section>;
}

/** The one empty state of All positions: one sentence and the way to Pools (plus Connect while no wallet is connected). */
function PositionsEmptyState({ connected, restoring, onConnect }: { connected: boolean; restoring?: boolean; onConnect: () => void }) {
  return <div data-testid="positions-empty-state" className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 sm:p-5">
    <p className="text-sm leading-6 text-cream/80">{connected ? "No positions in this wallet yet." : "Connect your wallet to see your positions."}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {!connected && <button type="button" onClick={onConnect} disabled={restoring} aria-busy={restoring || undefined} className="rounded-full bg-lemon px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-[#fff27f] disabled:cursor-wait disabled:opacity-60">{restoring ? "Connecting…" : "Connect wallet"}</button>}
      <a href={APP_ROUTES.rwaPairs} className="rounded-full border border-white/25 px-4 py-2 text-sm font-semibold text-cream transition-colors hover:border-white/50 hover:bg-white/[0.04]">Go to Pools</a>
    </div>
  </div>;
}

"use client";
import "@/lib/engine-host";

import type { ReactNode } from "react";
import { FIRST_CLICK_DIR } from "@/lib/unified-pools/model";
import { poolSupportsCalculator } from "@/lib/unified-pools/plan-support";
import { OpenPositionModal } from "../open-position-modal";
import { ShareCalcDialog } from "./share-calc-dialog";
import { PoolResults } from "./pool-results";
import type { UnifiedPoolFlags } from "./use-pool-sources";
import type { OpenRhcRequest } from "./panel/unified-pools-panel-model";
import { PoolsFilterBar } from "./panel/pools-filter-bar";
import { PoolsListStatus } from "./panel/pools-list-status";
import { RegistryOpenDialog } from "./panel/registry-open-dialog";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { useUnifiedPoolsPanel } from "./panel/use-unified-pools-panel";

export type { UnifiedPoolFlags };

/**
 * `/pools` pool list: Solana (Raydium; Orca / Meteora when their flags are on) and Robinhood Chain (Uniswap v4) in one
 * list. Cards or a sortable table, search, chain / protocol / TVL filters, and "Hide duplicate pools" (on by default;
 * see `lib/unified-pools/model.ts` for the rule). Opening a Solana pool connects the Solana wallet and opens the
 * existing Create position modal; opening a Robinhood Chain pool asks the page to open its dialog on the nav's EVM wallet.
 */
export function UnifiedPoolsPanel({ flags, onOpenRhc, deepLinkPool = "", deepLinkCalc = "", initialQuery = "", preview = EMPTY_POOL_PREVIEW, header, detailHrefs, snapshotApr, autoOpenFlagship = false, onUserOpenedPool, onPreviewClosed }: {
  flags: UnifiedPoolFlags;
  onOpenRhc: (request: OpenRhcRequest) => void;
  /** `?openPool=` from the URL: open this pool once it is listed. */
  deepLinkPool?: string;
  /** `?calc=` from the URL: open the share calculator when this pool supports it; otherwise ignored. */
  deepLinkCalc?: string;
  /** `?q=` from the URL (homepage hero search): prefill the list search. */
  initialQuery?: string;
  /** `?amount=` / `?preset=` from the URL: applied when Create position or a registry open opens. */
  preview?: PoolPreviewParams;
  header?: ReactNode;
  /** Server-built `pool.key → /pools/<slug>` map; missing keys stay unlinked. */
  detailHrefs?: Readonly<Record<string, string>>;
  /** Server snapshot's 7-day APR per pool key: shown for a pool whose live estimate failed to load. */
  snapshotApr?: Readonly<Record<string, number>>;
  /** Connected wallet with 0 active positions: open the flagship same-stock pool preview once. */
  autoOpenFlagship?: boolean;
  onUserOpenedPool?: () => void;
  /** Closing an auto-opened preview counts as dismissing it for this session. */
  onPreviewClosed?: () => void;
}) {
  const {
    loaded, loading, view, setView, filters, setFilter, showAll, setShowAll, sort, setSort, onSort, openPair, setOpenPair,
    pools, rwaListKeys, apr, selected, actionFor, registryOpen, setRegistryOpen, calcPool, setCalcPool, closeCalc,
    refresh, chains, protocols, errorList, copy, t,
  } = useUnifiedPoolsPanel({ flags, onOpenRhc, deepLinkPool, deepLinkCalc, initialQuery, snapshotApr, autoOpenFlagship, onUserOpenedPool });

  return <section id="pools" className="mt-3 scroll-mt-4" aria-labelledby="pools-heading">
    <div className="rounded-[28px] border border-white/12 bg-char p-4 sm:p-5">
      <h2 id="pools-heading" className="sr-only">{t.listHeading}</h2>
      {header}
      <PoolsFilterBar copy={copy} filters={filters} setFilter={setFilter} chains={chains} protocols={protocols}
        showAll={showAll} onToggleShowAll={() => setShowAll((value) => !value)} hiddenDuplicates={selected.hiddenDuplicates}
        sortKey={sort.key} onSortKey={(key) => setSort({ key, dir: FIRST_CLICK_DIR[key] })} view={view} setView={setView}
        refresh={refresh} loading={loading} />
      <PoolsListStatus t={t} errorList={errorList} loading={loading} poolCount={pools.length} shownCount={selected.pools.length} />
    </div>

    {selected.pools.length > 0 && (
      <PoolResults mode="full" view={view} pools={selected.pools} apr={apr} actionFor={actionFor} sort={sort} onSort={onSort}
        icons={loaded.icons} onCalculate={(pool) => { if (poolSupportsCalculator(pool)) setCalcPool(pool); }} detailHrefs={detailHrefs} />
    )}

    {calcPool && <ShareCalcDialog key={calcPool.key} pool={calcPool} open={actionFor(calcPool)} onClose={() => { closeCalc(); onPreviewClosed?.(); }} />}
    {openPair && <OpenPositionModal pair={openPair} preview={preview} onClose={() => { setOpenPair(null); onPreviewClosed?.(); }} />}
    {registryOpen && <RegistryOpenDialog key={registryOpen.key} pool={registryOpen} rwaList={rwaListKeys.has(registryOpen.key)} preview={preview} onClose={() => { setRegistryOpen(null); onPreviewClosed?.(); }} />}
  </section>;
}

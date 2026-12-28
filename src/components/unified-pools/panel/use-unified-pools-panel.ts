import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_FILTERS, DEFAULT_SORT, findDeepLinkedPool, selectPools,
  type PoolFilters, type SortKey, type UnifiedPool,
} from "@/lib/unified-pools/model";
import { basePool, rhcPool, rhcPoolView, solanaPool, type BasePoolRow, type RhcPoolSummary, type SolanaPoolRow } from "@/lib/unified-pools/rows";
import { poolSupportsCalculator } from "@/lib/unified-pools/plan-support";
import { rankGroupLookup } from "@/lib/unified-pools/apr7d";
import { usePoolsCopy } from "@/lib/use-pools-copy";
import { clearPoolRangeAprClientCache } from "../../range-apr/pool-range-apr-client";
import type { OpenPositionPair } from "../../use-open-position-controller";
import { useWalletConnection } from "../../wallet-connection";
import { usePoolsApr7d } from "../use-pools-apr7d";
import type { OpenAction } from "../pool-list";
import { usePoolSources, type UnifiedPoolFlags } from "../use-pool-sources";
import { dexDescriptors } from "@/lib/dex/client";
import { resolveOpenDispatch } from "../open-dispatch";
import { nextSort, type OpenRhcRequest } from "./unified-pools-panel-model";
import { flagshipPoolFromList } from "@/lib/post-connect-guidance";

type Args = {
  flags: UnifiedPoolFlags;
  onOpenRhc: (request: OpenRhcRequest) => void;
  deepLinkPool: string;
  deepLinkCalc: string;
  initialQuery: string;
  snapshotApr: Readonly<Record<string, number>> | undefined;
  /** After connect, a wallet with 0 active positions opens the flagship same-stock pool once. */
  autoOpenFlagship?: boolean;
  onUserOpenedPool?: () => void;
};

/**
 * State of the `/pools` list: sources, filters, sort, view, 7-day APR, the selected rows, the open / calculator
 * dispatch, and the `?openPool=` / `?calc=` deep links.
 */
export function useUnifiedPoolsPanel({ flags, onOpenRhc, deepLinkPool, deepLinkCalc, initialQuery, snapshotApr, autoOpenFlagship = false, onUserOpenedPool }: Args) {
  const { connected, connect } = useWalletConnection();
  const { loaded, errors, loading, refreshKey, refresh: reloadSources } = usePoolSources(flags);
  const [view, setView] = useState<"cards" | "list">("cards");
  const [filters, setFilters] = useState<PoolFilters>(() => {
    const query = initialQuery.trim();
    return query ? { ...DEFAULT_FILTERS, query } : DEFAULT_FILTERS;
  });
  const [showAll, setShowAll] = useState(false);
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [openPair, setOpenPair] = useState<OpenPositionPair | null>(null);

  const pools = useMemo(() => {
    const seen = new Set<string>();
    const all = [
      ...loaded.rows.map((row) => solanaPool(row as SolanaPoolRow)),
      ...loaded.rhc.map((summary) => rhcPool(summary as RhcPoolSummary)).filter((pool): pool is UnifiedPool => pool !== null),
      ...loaded.base.flatMap((row) => { const pool = basePool(row as BasePoolRow); return pool ? [pool] : []; }),
    ];
    return all.filter((pool) => (seen.has(pool.key) ? false : (seen.add(pool.key), true)));
  }, [loaded]);
  const rowsByKey = useMemo(() => new Map(loaded.rows.map((row) => [`solana:${row.poolAddress}`, row as SolanaPoolRow])), [loaded.rows]);
  const rhcByKey = useMemo(() => new Map(loaded.rhc.map((summary) => [`robinhood:${summary.poolId.toLowerCase()}`, summary as RhcPoolSummary])), [loaded.rhc]);

  const rwaListKeys = useMemo(() => new Set(loaded.rwaList ?? []), [loaded.rwaList]);
  const apr = usePoolsApr7d(pools, refreshKey, rwaListKeys, snapshotApr);
  const apr7d = useCallback((pool: UnifiedPool) => { const state = apr[pool.key]; return state?.status === "ready" ? state.aprPct : null; }, [apr]);
  // By APR (either direction): normal pools, then Low TVL, then pools not supported yet.
  const group = useMemo(() => rankGroupLookup(), []);
  const selected = useMemo(() => selectPools(pools, { filters, hideDuplicates: !showAll, sort, apr7d, group }), [pools, filters, showAll, sort, apr7d, group]);

  /** `connectWallet: false` for deep links: the Create position dialog opens with its own Connect wallet button. */
  const openPool = useCallback((pool: UnifiedPool, connectWallet = true) => {
    // E-move: `openUi` from `uiFor` in the registry, not `chainMeta.opensRhcDialog` / descriptor presence.
    if (resolveOpenDispatch(pool).button.handler === "rhc-dialog") {
      const summary = rhcByKey.get(pool.key);
      const view = summary ? rhcPoolView(summary as RhcPoolSummary) : null;
      if (view) onOpenRhc({ pool: view });
      return;
    }
    const row = rowsByKey.get(pool.key);
    if (!row) return;
    if (connectWallet && !connected) connect();
    setOpenPair({ poolAddress: row.poolAddress, mintA: row.mintA, mintB: row.mintB, symbolA: row.symbolA, symbolB: row.symbolB,
      wrappedSymbol: row.wrappedSymbol, plainSymbol: row.plainSymbol, feeTierBps: row.feeTierBps, token2022A: row.token2022A,
      token2022B: row.token2022B, freezeRisk: row.freezeRisk, multiplierA: row.multiplierA, multiplierB: row.multiplierB });
  }, [connected, connect, onOpenRhc, rhcByKey, rowsByKey]);

  const markUserOpened = useCallback(() => { onUserOpenedPool?.(); }, [onUserOpenedPool]);

  const [registryOpen, setRegistryOpen] = useState<UnifiedPool | null>(null);
  const [calcPool, setCalcPool] = useState<UnifiedPool | null>(null);
  const closeCalc = useCallback(() => setCalcPool(null), []);
  const actionFor = useCallback((pool: UnifiedPool): OpenAction => {
    const { button } = resolveOpenDispatch(pool);
    if (button.handler === "unsupported") return { kind: "unsupported", reason: button.reason! };
    if (button.handler === "none") return { kind: "none", reason: button.reason! };
    if (button.handler === "registry" || button.handler === "evm-dialog") return { kind: "open", onOpen: () => {
      markUserOpened();
      if (!dexDescriptors.descriptorFor(pool.protocol)?.meta.evmChainId && !connected) connect();
      setRegistryOpen(pool);
    } };
    return { kind: "open", onOpen: () => { markUserOpened(); openPool(pool); } };
  }, [openPool, connected, connect, markUserOpened]);

  const openCalc = useCallback((pool: UnifiedPool) => {
    markUserOpened();
    setCalcPool(pool);
  }, [markUserOpened]);

  // Deep link (`/pools?openPool=…`, where `/app/rhc` and old `/app?openPool=` links redirect): open that pool once it is listed.
  const [deepLinked, setDeepLinked] = useState(false);
  useEffect(() => {
    if (deepLinked || !deepLinkPool || loading) return;
    const pool = findDeepLinkedPool(pools, deepLinkPool);
    const timer = window.setTimeout(() => {
      setDeepLinked(true);
      if (!pool) return;
      const { deepLink } = resolveOpenDispatch(pool);
      // No auto-connect for a deep link: each dialog shows its own Connect wallet button.
      if (deepLink.handler === "registry" || deepLink.handler === "evm-dialog") setRegistryOpen(pool);
      else if (deepLink.handler === "native-modal" || deepLink.handler === "rhc-dialog") openPool(pool, false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [deepLinkPool, deepLinked, loading, pools, openPool]);

  // Deep link (`/pools?calc=…`, including from the homepage "Calculate" link): open the calculator once the pool is listed.
  const [deepCalced, setDeepCalced] = useState(false);
  useEffect(() => {
    if (deepCalced || !deepLinkCalc || loading) return;
    const pool = findDeepLinkedPool(pools, deepLinkCalc);
    const timer = window.setTimeout(() => {
      setDeepCalced(true);
      if (pool && poolSupportsCalculator(pool)) setCalcPool(pool);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [deepLinkCalc, deepCalced, loading, pools]);

  // Zero-position post-connect: open the highest-TVL same-stock pool once the list is ready.
  // Deep links and a pool the visitor already opened win; this never runs while `autoOpenFlagship` is false.
  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (!autoOpenFlagship || autoOpened || deepLinkPool || deepLinkCalc || loading) return;
    const alreadyOpen = Boolean(openPair || registryOpen || calcPool);
    const pool = alreadyOpen ? null : flagshipPoolFromList(pools);
    const timer = window.setTimeout(() => {
      setAutoOpened(true);
      if (!pool) return;
      const { deepLink } = resolveOpenDispatch(pool);
      if (deepLink.handler === "registry" || deepLink.handler === "evm-dialog") setRegistryOpen(pool);
      else if (deepLink.handler === "native-modal" || deepLink.handler === "rhc-dialog") openPool(pool, false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autoOpenFlagship, autoOpened, deepLinkPool, deepLinkCalc, loading, pools, openPair, registryOpen, calcPool, openPool]);

  const refresh = () => {
    clearPoolRangeAprClientCache();
    reloadSources();
  };
  const onSort = (key: SortKey) => setSort((current) => nextSort(current, key));
  const setFilter = <K extends keyof PoolFilters>(key: K, value: PoolFilters[K]) => setFilters((current) => ({ ...current, [key]: value }));

  const chains = [...new Set(pools.map((pool) => pool.chain))];
  const protocols = [...new Set(pools.map((pool) => pool.protocol))];
  const errorList = Object.values(errors);
  const copy = usePoolsCopy();
  const t = copy.toolbar;


  return {
    loaded, loading, view, setView, filters, setFilter, showAll, setShowAll, sort, setSort, onSort, openPair, setOpenPair,
    pools, rwaListKeys, apr, selected, actionFor, registryOpen, setRegistryOpen, calcPool, setCalcPool: openCalc, closeCalc,
    refresh, chains, protocols, errorList, copy, t,
  };
}

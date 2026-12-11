"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildHomepagePools,
  homepageFullListCount,
  homepageRows,
  type HomepagePool,
  type HomepagePoolsSnapshot,
  type HomepageSolanaRow,
  type HomepageSourceTime,
} from "@/lib/homepage-pools";
import { isMeteoraDlmmDiscoveryEnabled, isOrcaDiscoveryEnabled, isRhcUniv4DiscoveryEnabled } from "@/lib/protocol-flags";
import {
  type PoolChain, type UnifiedPool,
} from "@/lib/unified-pools/model";
import { uiFor } from "@/lib/dex/client";
import { openAction } from "@/lib/unified-pools/open-action";
import type { Apr7dState } from "@/lib/unified-pools/apr7d";
import type { RhcPoolSummary } from "@/lib/unified-pools/rows";
import { PoolResults } from "./unified-pools/pool-results";
import { loadEnabledPoolSources } from "./unified-pools/use-pool-sources";
import { usePoolsApr7d } from "./unified-pools/use-pools-apr7d";
import { rankGroupLookup } from "@/lib/unified-pools/apr7d";
import type { TokenIconMap } from "@/lib/token-icons/map";
import { formatUpdatedLabel } from "@/lib/homepage-copy";
import { useHomepageCopy } from "@/lib/use-homepage-copy";
import { useLocale } from "@/i18n/locale-context";

type ChainPools = Partial<Record<PoolChain, HomepagePool[]>>;

function splitByChain(pools: readonly HomepagePool[] | undefined): ChainPools {
  const out: ChainPools = {};
  for (const pool of pools ?? []) (out[pool.chain] ??= []).push(pool);
  return out;
}

type HomepagePoolsData = {
  /** Every pool of both chains (null until the first list arrives when there was no server snapshot). */
  pools: HomepagePool[] | null;
  apr: Readonly<Record<string, Apr7dState | undefined>>;
  /** The 7-day APR that ranks a pool: the client estimate once loaded, the server snapshot's until then. */
  apr7d: (pool: UnifiedPool) => number | null;
  group: ReturnType<typeof rankGroupLookup>;
  icons: TokenIconMap | undefined;
  updatedText: string | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
};

/**
 * The homepage's pools, for the top-5 block. `initial` is the server snapshot (ISR) so the
 * prerendered HTML already lists the pools (ranked by the saved 7-day APRs) plus the "Updated … UTC" time of the saved
 * lists; after mount it refreshes from the same enabled pool sources as `/pools` (the saved RWA list plus each
 * registry venue that source table turns on, including Byreal when money ops are on). A source that fails keeps
 * its previous rows. Without a snapshot `pools` stays null until a fetch returns.
 */
export function useHomepagePools(initial?: HomepagePoolsSnapshot | null): HomepagePoolsData {
  const copy = useHomepageCopy();
  const locale = useLocale();
  const [byChain, setByChain] = useState<ChainPools | null>(() => (initial ? splitByChain(initial.pools) : null));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initial);
  const [icons, setIcons] = useState<TokenIconMap | undefined>(initial?.tokenIcons);
  const [updated, setUpdated] = useState<HomepageSourceTime[]>(initial?.updated ?? []);

  const hasRows = useRef(Boolean(initial?.pools.length));
  const load = useCallback(async (signal?: AbortSignal) => {
    const { sources, results } = await loadEnabledPoolSources({
      orca: isOrcaDiscoveryEnabled(),
      meteora: isMeteoraDlmmDiscoveryEnabled(),
      rhc: isRhcUniv4DiscoveryEnabled(),
    }, signal);
    if (signal?.aborted) return;
    setLoading(false);
    const fulfilled = results.some((result) => result.status === "fulfilled");
    if (!fulfilled) {
      // Keep showing the server snapshot when the refresh fails; only an empty list shows the error.
      if (hasRows.current) return;
      const reason = results.find((result): result is PromiseRejectedResult => result.status === "rejected")?.reason;
      setError(reason instanceof Error ? reason.message : copy.topPools.loadError);
      return;
    }
    const pairIndexes = sources.flatMap((spec, index) => (spec.source === "rhc" ? [] : [index]));
    const rhcIndex = sources.findIndex((spec) => spec.source === "rhc");
    const rwaIndex = sources.findIndex((spec) => spec.source === "raydium");
    const pairOk = pairIndexes.some((index) => results[index]?.status === "fulfilled");
    const rwaOk = rwaIndex >= 0 && results[rwaIndex]?.status === "fulfilled";
    const protocolsOf = (ok: boolean) => new Set(pairIndexes.flatMap((index) => {
      const result = results[index];
      const matched = ok ? result?.status === "fulfilled" : result?.status !== "fulfilled";
      return matched ? sources[index]!.protocols ?? [] : [];
    }));
    const successfulProtocols = protocolsOf(true);
    const failedProtocols = protocolsOf(false);
    const freshRows = pairIndexes.flatMap((index) => {
      const result = results[index];
      return result?.status === "fulfilled" && Array.isArray(result.value.rows) ? result.value.rows : [];
    });
    setByChain((current) => {
      const next: ChainPools = { ...current };
      if (pairOk) {
        const fresh = buildHomepagePools({ solana: freshRows as HomepageSolanaRow[] });
        const kept = (current?.solana ?? []).filter((pool) => {
          if (successfulProtocols.has(pool.protocol)) return false;
          if (!rwaOk) return true;
          return failedProtocols.has(pool.protocol);
        });
        const byKey = new Map<string, HomepagePool>();
        for (const pool of kept) byKey.set(pool.key, pool);
        for (const pool of fresh) byKey.set(pool.key, pool);
        next.solana = [...byKey.values()];
      }
      const rhcResult = rhcIndex >= 0 ? results[rhcIndex] : undefined;
      if (rhcResult?.status === "fulfilled") {
        const pools = Array.isArray(rhcResult.value.rhc) ? rhcResult.value.rhc : [];
        next.robinhood = buildHomepagePools({ rhc: pools as RhcPoolSummary[] });
      }
      hasRows.current = Boolean(next.solana?.length || next.robinhood?.length);
      return next;
    });
    const rwaResult = rwaIndex >= 0 ? results[rwaIndex] : undefined;
    if (rwaResult?.status === "fulfilled" && rwaResult.value.icons) setIcons(rwaResult.value.icons);
    setUpdated((current) => {
      const next = new Map(current.map((entry) => [entry.chain, entry]));
      results.forEach((result) => {
        if (result.status !== "fulfilled") return;
        for (const entry of result.value.updated ?? []) next.set(entry.chain, entry);
      });
      return (["solana", "robinhood"] as const).flatMap((chain) => next.get(chain) ?? []);
    });
    setError(null);
  }, [copy]);

  useEffect(() => {
    const aborter = new AbortController();
    const timer = window.setTimeout(() => {
      void load(aborter.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      aborter.abort();
    };
  }, [load]);

  const pools = useMemo(() => (byChain ? [...(byChain.solana ?? []), ...(byChain.robinhood ?? [])] : null), [byChain]);
  // Every pool is listed, so every pool's 7-day APR is loaded (the /pools APR state). Every Solana pool here
  // comes from `/api/rwa-pairs`, so its Meteora pools read their saved APR snapshot.
  const all = useMemo(() => pools ?? [], [pools]);
  const rwaListKeys = useMemo(() => new Set(all.filter((pool) => uiFor(pool.protocol).rangeApr?.rwaListRoute === "pool").map((pool) => pool.key)), [all]);
  const serverApr = initial?.apr7d;
  const apr = usePoolsApr7d(all, 0, rwaListKeys, serverApr);
  // Until a pool's estimate loads on the client, the server snapshot's value ranks it (and is printed in the top-5
  // block), so the server HTML and the first client render list the same pools, in the same order, with the same numbers.
  const apr7d = useCallback((pool: UnifiedPool) => {
    const state = apr[pool.key];
    if (state?.status === "ready") return state.aprPct;
    // Missing, or no complete day of data: no APR, so it is left out of the ranking.
    if (state && state.status !== "loading") return null;
    const saved = serverApr?.[pool.key];
    return typeof saved === "number" && Number.isFinite(saved) ? saved : null;
  }, [apr, serverApr]);
  const group = useMemo(() => rankGroupLookup(), []);
  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    void load();
  }, [load]);
  return { pools, apr, apr7d, group, icons, updatedText: formatUpdatedLabel(updated, locale), loading, error, retry };
}


/**
 * The homepage's single top-5 block: `PoolResults` in `mode="top"`.
 */
export function HomepageTopPools({ data, detailHrefs }: {
  data: HomepagePoolsData;
  detailHrefs?: Readonly<Record<string, string>>;
}) {
  const rows = useMemo(() => (data.pools ? homepageRows(data.pools, data.apr7d, data.group) : []), [data.pools, data.apr7d, data.group]);
  const totalCount = useMemo(() => (data.pools ? homepageFullListCount(data.pools, data.apr7d, data.group) : 0), [data.pools, data.apr7d, data.group]);
  return <PoolResults
    mode="top"
    pools={rows}
    apr={data.apr}
    apr7d={data.apr7d}
    actionFor={openAction}
    icons={data.icons}
    totalCount={data.pools ? totalCount : null}
    updatedText={data.updatedText}
    loading={Boolean(data.loading && !data.pools)}
    error={data.pools ? null : data.error}
    onRetry={data.retry}
    detailHrefs={detailHrefs}
  />;
}

"use client";

import { notFound } from "next/navigation";
import { useMemo } from "react";
import { PublicPoolPage } from "@/components/public-pool-page";
import { usePoolSources } from "@/components/unified-pools/use-pool-sources";
import type { Locale } from "@/i18n/config";
import type { HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { poolsCopy } from "@/lib/pools-copy";
import { findPublicPoolPageModel, localizedPoolPageModel } from "@/lib/public-pool-pages";
import { unifiedPoolFlags } from "@/lib/unified-pools/flags";
import { basePool, rhcPool, solanaPool, type BasePoolRow, type RhcPoolSummary, type SolanaPoolRow } from "@/lib/unified-pools/rows";

/**
 * Used when the server snapshot could not be loaded (the saved store is down, or this build has no gateway).
 * The browser reads the same pool sources as `/pools` and resolves the slug. A slug that is absent once those
 * sources have loaded is a real miss. 7d APR stays empty here: that number comes from the server snapshot's
 * range-APR read, and a missing snapshot has no series to show.
 */
export function PublicPoolPageFallback({ slug, locale, preview = EMPTY_POOL_PREVIEW }: { slug: string; locale: Locale; preview?: PoolPreviewParams }) {
  const flags = unifiedPoolFlags();
  const { loaded, loading } = usePoolSources({ orca: flags.orca, meteora: flags.meteora, rhc: flags.rhc });
  const model = useMemo(() => {
    if (loading) return null;
    const pools = [
      ...loaded.rows.map((row) => solanaPool(row as SolanaPoolRow)),
      ...loaded.rhc.flatMap((row) => {
        const pool = rhcPool(row as RhcPoolSummary);
        return pool ? [pool] : [];
      }),
      ...loaded.base.flatMap((row) => {
        const pool = basePool(row as BasePoolRow);
        return pool ? [pool] : [];
      }),
    ];
    const snapshot: HomepagePoolsSnapshot = { pools, apr7d: {}, updated: loaded.updated, tokenIcons: loaded.icons };
    const page = findPublicPoolPageModel(snapshot, slug);
    return page ? localizedPoolPageModel(page, locale) : undefined;
  }, [loaded, loading, slug, locale]);

  if (loading || model === null) return <p className="p-8 text-sm text-cream">{poolsCopy(locale).detail.loading}</p>;
  if (!model) notFound();
  return <PublicPoolPage model={model} locale={locale} preview={preview} />;
}

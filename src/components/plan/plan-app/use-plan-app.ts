"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePublicPathname } from "@/i18n/navigation";
import {
  applyPlanChange,
  parsePlanSetup,
  type PlanSetup,
} from "@/lib/lp-plan-intent";
import { parsePairLabel, parseSolanaAddress, resolvePlanSelection } from "@/lib/lp-plan-selection";
import { effectiveExit, planPoolTerms, projectPoolPlan } from "@/lib/lp-plan-pool-terms";
import { lowPlanApr, pairLabelSymbols, planShareSymbol } from "@/lib/lp-plan-shares";
import { dexDescriptors, uiFor } from "@/lib/dex/client";
import { poolPlanCapability } from "@/lib/unified-pools/plan-support";
import { useWalletConnection } from "@/components/wallet-connection";
import type { ChartStatus } from "../comparison-chart";
import type { IntentField } from "../intent-sentence";
import { usePoolYield } from "../use-pool-yield";
import { useRwaPairs } from "../use-rwa-pairs";
import { fieldFromParam, syncPlanUrl } from "./plan-app-model";
import { useClientNow } from "./use-client-now";

/** The Plan page's state: the URL selection, the editable setup, the pool's terms and the projections built from them. */
export function usePlanApp() {
  const params = useSearchParams();
  const pathname = usePublicPathname();
  const wallet = useWalletConnection();
  const positionId = parseSolanaAddress(params.get("position"));
  const urlPool = parseSolanaAddress(params.get("pool"));
  const urlPair = parsePairLabel(params.get("pair"));
  const pairs = useRwaPairs();
  const pairRows = pairs.status === "ready" ? pairs.rows : [];
  const fromUrl = resolvePlanSelection({
    poolId: urlPool,
    pair: urlPair,
    pairs: pairRows,
  });
  const [chosen, setChosen] = useState<{ poolId?: string; pair?: string } | null>(null);
  const selection = chosen ?? fromUrl;
  const [setup, setSetup] = useState(() => parsePlanSetup(params));
  const [active, setActive] = useState<IntentField>(() => fieldFromParam(params.get("edit")));
  const now = useClientNow();
  const poolId = selection.poolId;
  const pair = selection.pair;
  const row = poolId ? pairRows.find((candidate) => candidate.poolAddress === poolId) : undefined;
  // The pool's DEX: the pool list's row, else the link's `protocol` (still loading, or a pool the list no longer has).
  const urlProtocol = poolId && poolId === urlPool ? params.get("protocol") ?? undefined : undefined;
  const protocol = row?.protocol ?? urlProtocol;
  // A DEX whose registered plan capability is off (the same one that hides Calculate, e.g. read-only Orca) gets no
  // projection at all, so it can never fall back to another DEX's terms (the legacy ~1% open cost, Raydium's cut).
  const planCapability = protocol ? poolPlanCapability({ protocol }) : null;
  const planBlockedReason = planCapability && !planCapability.supported ? planCapability.reason : null;
  const poolYield = usePoolYield(planBlockedReason ? undefined : poolId);
  // Per-DEX terms (opening cost, exits, whether the pool opens) come from the pool's descriptor; no protocol branches.
  // Only a pool on the loaded list opens from here.
  const terms = useMemo(() => planPoolTerms({
    descriptor: protocol ? dexDescriptors.descriptorFor(protocol) : null,
    useDescriptorPlanTerms: protocol ? uiFor(protocol).useDescriptorPlanTerms : false,
    listOpenReason: row
      ? (row.protocol ? uiFor(row.protocol).planOpenUnavailableReason ?? null : null)
      : pairs.status === "loading"
        ? "Reading the SoFinance pool list."
        : pairs.status === "ready"
          ? "This pool isn't on the SoFinance pool list, so it can't be opened from here."
          : "The SoFinance pool list could not be read, so this pool can't be opened from here.",
    symbols: row ? [row.wrappedSymbol, row.plainSymbol] : undefined,
  }), [row, protocol, pairs.status]);
  const shownSetup = useMemo(() => ({ ...setup, exitAsset: effectiveExit(setup.exitAsset, terms.exits) }), [setup, terms.exits]);
  const best = poolYield.status === "ready" ? poolYield.best : null;

  useEffect(() => {
    if (!poolId) return;
    syncPlanUrl(pathname, { poolId, pair, protocol });
  }, [pathname, poolId, pair, protocol]);

  const change = (patch: Partial<PlanSetup>) => setSetup((current) => applyPlanChange(current, patch));

  // LP share of the pool fee APR, the DEX's opening cost and the closing cost of the chosen exit (`projectPoolPlan`).
  const exit = shownSetup.exitAsset;
  const comparison = useMemo(() => {
    if (!best) return null;
    return projectPoolPlan({ capital: setup.amount, days: setup.days, window: best, terms, exit });
  }, [setup.amount, setup.days, best, terms, exit]);

  // The same plan at the lowest recent window's APR, so the chart shows the spread of 7 / 30 / 90-day history.
  const lowComparison = useMemo(() => {
    if (!best) return null;
    const low = lowPlanApr(best, best.windows);
    if (!low) return null;
    return projectPoolPlan({ capital: setup.amount, days: setup.days, window: low, terms, exit });
  }, [setup.amount, setup.days, best, terms, exit]);
  // Shares are counted in the pool's stock; from the URL pair label while the pool list is still loading.
  const shareSymbol = planShareSymbol(row ?? pairLabelSymbols(pair));

  const resolvingPair = Boolean(!poolId && pair && pairs.status === "loading");
  const status: ChartStatus = planBlockedReason ? "unavailable" : resolvingPair ? "loading" : poolYield.status === "idle" ? "idle" : poolYield.status;
  const reason = planBlockedReason
    ? `Planning isn't available for ${protocol ? dexDescriptors.descriptorFor(protocol)?.displayName ?? "this DEX's" : "this DEX's"} pools yet, so there is no estimate.`
    : poolYield.status === "unavailable"
      ? poolYield.reason
      : !poolId && pair && pairs.status !== "loading"
        ? "This link names a pair but has no pool id, so there is no fee series to average."
        : undefined;

  const choosePool = (nextId: string) => {
    const resolved = resolvePlanSelection({ poolId: nextId, pairs: pairRows });
    setChosen(resolved);
    syncPlanUrl(pathname, { ...resolved, protocol: pairRows.find((candidate) => candidate.poolAddress === resolved.poolId)?.protocol });
  };

  return {
    wallet,
    positionId,
    pairs,
    pairRows,
    active,
    setActive,
    now,
    poolId,
    pair,
    terms,
    shownSetup,
    best,
    change,
    comparison,
    lowComparison,
    shareSymbol,
    status,
    reason,
    choosePool,
  };
}

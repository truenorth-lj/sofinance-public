"use client";

import { useEffect, useMemo, useState } from "react";
import { SiteLogo } from "@/components/site-logo";
import { FEE_NOTE, SELF_CUSTODY } from "@/lib/base-stock/copy";
import type { ListedPool, RangeSuggestion } from "@/lib/base-stock/types";
import type { BaseVenue } from "@/lib/base-stock/venues";

type WindowId = "7d" | "30d";

const VENUES: { id: BaseVenue; label: string }[] = [
  { id: "aerodrome-slipstream", label: "Aerodrome Slipstream" },
  { id: "uniswap-v4", label: "Uniswap v4" },
];

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const price = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

function money(value: number | null): string {
  return value === null ? "—" : usd.format(value);
}

function shortId(value: string): string {
  return value.length <= 14 ? value : `${value.slice(0, 8)}…${value.slice(-4)}`;
}

function bestPool(pools: ListedPool[], token: string, venue: BaseVenue): ListedPool | null {
  const rows = pools.filter((pool) => pool.token === token && pool.venue === venue);
  const usdc = rows.filter((pool) => pool.quote === "USDC");
  const candidates = usdc.length ? usdc : rows;
  return candidates.sort((left, right) => right.tvlUsd - left.tvlUsd)[0] ?? null;
}

export type BaseDemoViewProps = {
  pools: ListedPool[];
  selectedToken: string;
  selectedPoolId: string;
  window: WindowId;
  range: RangeSuggestion | null;
  poolsError: string | null;
  rangeError: string | null;
  loadingPools: boolean;
  loadingRange: boolean;
  customMin: string;
  customMax: string;
  onToken: (token: string) => void;
  onPool: (poolId: string) => void;
  onWindow: (window: WindowId) => void;
  onCustomMin: (value: string) => void;
  onCustomMax: (value: string) => void;
  onCheckRange: () => void;
};

export function BaseDemoView({
  pools, selectedToken, selectedPoolId, window, range, poolsError, rangeError, loadingPools, loadingRange,
  customMin, customMax, onToken, onPool, onWindow, onCustomMin, onCustomMax, onCheckRange,
}: BaseDemoViewProps) {
  const tokens = useMemo(() => {
    const totals = new Map<string, number>();
    for (const pool of pools) totals.set(pool.token, (totals.get(pool.token) ?? 0) + pool.tvlUsd);
    return [...totals.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).map(([token]) => token);
  }, [pools]);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6" data-testid="base-demo">
      <header className="flex flex-col gap-4">
        <SiteLogo />
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-cream/60">Base mainnet · read only</p>
          <h1 className="mt-2 font-display text-3xl font-bold text-cream">Base stock pools</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-cream/80">{SELF_CUSTODY}</p>
          <p className="mt-2 text-sm text-cream/70" data-testid="fees-note">{FEE_NOTE}</p>
        </div>
      </header>

      {loadingPools ? <p className="text-sm text-cream/70">Reading public pool data.</p> : null}
      {poolsError ? <p className="text-sm text-cream/80" role="alert">{poolsError}</p> : null}

      {tokens.length ? (
        <label className="flex max-w-xs flex-col gap-2 text-sm text-cream/80">
          Stock
          <select
            className="rounded-xl border border-white/15 bg-char px-3 py-2 text-cream"
            value={selectedToken}
            onChange={(event) => onToken(event.target.value)}
            data-testid="stock-picker"
          >
            {tokens.map((token) => <option key={token} value={token}>{token}</option>)}
          </select>
        </label>
      ) : null}

      <section className="grid gap-4 md:grid-cols-2" aria-label="Venue comparison">
        {VENUES.map((venue) => {
          const pool = bestPool(pools, selectedToken, venue.id);
          const selected = pool?.poolId === selectedPoolId;
          return (
            <article
              key={venue.id}
              data-testid={`venue-${venue.id}`}
              className={`rounded-[24px] border p-5 ${selected ? "border-cream/70 bg-char" : "border-white/12 bg-char/60"}`}
            >
              <h2 className="font-display text-lg font-bold text-cream">{venue.label}</h2>
              {pool ? (
                <div className="mt-4 flex flex-col gap-2 text-sm text-cream/80">
                  <p>{pool.token} / {pool.quote}</p>
                  <p>Fee tier {pool.feeTier ?? "unavailable"}</p>
                  <p>TVL {money(pool.tvlUsd)}</p>
                  <p>24h volume {money(pool.volume24hUsd)}</p>
                  <p className="break-all font-mono text-xs text-cream/60" title={pool.poolId}>{shortId(pool.poolId)}</p>
                  <p data-testid={`${venue.id}-note`}>{pool.note}</p>
                  <button
                    type="button"
                    className="mt-2 w-fit rounded-full border border-white/20 px-4 py-2 text-cream"
                    onClick={() => onPool(pool.poolId)}
                    aria-pressed={selected}
                  >
                    {selected ? "Showing this pool" : "Use this pool"}
                  </button>
                </div>
              ) : (
                <p className="mt-4 text-sm text-cream/70">No verified pool for this stock on this venue.</p>
              )}
            </article>
          );
        })}
      </section>

      <section className="rounded-[24px] border border-white/12 bg-char p-5" aria-label="Suggested range" data-testid="range-panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-cream">Suggested range</h2>
          <div className="flex gap-2">
            {(["7d", "30d"] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={`rounded-full px-3 py-1 text-sm ${window === option ? "bg-cream text-canvas" : "border border-white/20 text-cream"}`}
                onClick={() => onWindow(option)}
                aria-pressed={window === option}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
        {loadingRange ? <p className="mt-4 text-sm text-cream/70">Reading public pool data.</p> : null}
        {rangeError ? <p className="mt-4 text-sm text-cream/80" role="alert">{rangeError}</p> : null}
        {range ? (
          <div className="mt-4 flex flex-col gap-4">
            <p className="text-sm text-cream/70">{range.priceUnit}</p>
            {range.center !== null || range.currentPrice !== null ? (
              <p className="text-sm text-cream/80" data-testid="range-prices">
                {range.center !== null ? `Centre ${price.format(range.center)} (average of included US-session closes). ` : ""}
                {range.currentPrice !== null ? `Current price ${price.format(range.currentPrice)}.` : ""}
              </p>
            ) : null}
            {range.reason ? <p className="text-sm text-cream/80">{range.reason}</p> : null}
            <div className="grid gap-3 md:grid-cols-3">
              {range.presets.map((preset) => (
                <div key={preset.id} data-testid={`range-${preset.id}`} className="rounded-2xl border border-white/10 p-4">
                  <p className="font-display font-bold text-cream">{preset.name}</p>
                  <p className="mt-2 text-sm text-cream/80">{price.format(preset.priceLower)} – {price.format(preset.priceUpper)}</p>
                  <p className="mt-2 text-sm text-cream">{preset.label}</p>
                </div>
              ))}
            </div>
            {range.custom ? (
              <p className="text-sm text-cream" data-testid="custom-range">
                Custom {price.format(range.custom.priceMin)} – {price.format(range.custom.priceMax)}. {range.custom.label}
              </p>
            ) : null}
            <div className="text-sm leading-6 text-cream/70" data-testid="session-flags">
              <p>{range.session.includedHours} US-session hours included. {range.session.offHours} off-hours excluded. {range.session.staleNavHours} stale NAV hours excluded.</p>
              <p>{range.session.offHoursNote}</p>
              <p>{range.session.staleNavNote}</p>
            </div>
            <p className="text-sm text-cream/70">{range.note}</p>
          </div>
        ) : null}
        <form
          className="mt-5 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onCheckRange();
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-cream/70">
            Min
            <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" inputMode="decimal" value={customMin} onChange={(event) => onCustomMin(event.target.value)} data-testid="custom-min" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-cream/70">
            Max
            <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" inputMode="decimal" value={customMax} onChange={(event) => onCustomMax(event.target.value)} data-testid="custom-max" />
          </label>
          <button type="submit" className="rounded-full border border-white/20 px-4 py-2 text-sm text-cream">Check this range</button>
        </form>
      </section>
    </main>
  );
}

type PoolResponse = { pools?: ListedPool[]; error?: string };
type RangeResponse = RangeSuggestion & { error?: string };

export function BaseDemoPage() {
  const [pools, setPools] = useState<ListedPool[]>([]);
  const [poolsError, setPoolsError] = useState<string | null>(null);
  const [loadingPools, setLoadingPools] = useState(true);
  const [token, setToken] = useState("");
  const [poolId, setPoolId] = useState("");
  const [window, setWindow] = useState<WindowId>("7d");
  const [range, setRange] = useState<RangeSuggestion | null>(null);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [loadingRange, setLoadingRange] = useState(false);
  const [customMin, setCustomMin] = useState("");
  const [customMax, setCustomMax] = useState("");
  const [applied, setApplied] = useState<{ priceMin: number; priceMax: number } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/base-stock/pools", { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as PoolResponse;
        if (!response.ok || !body.pools) throw new Error(body.error ?? "Pool data is temporarily unavailable.");
        return body.pools;
      })
      .then((rows) => {
        setPools(rows);
        const first = [...rows].sort((left, right) => right.tvlUsd - left.tvlUsd)[0];
        if (first) {
          setToken(first.token);
          const same = rows.filter((pool) => pool.token === first.token);
          const usdc = same.filter((pool) => pool.quote === "USDC");
          const pick = [...(usdc.length ? usdc : same)].sort((left, right) => right.tvlUsd - left.tvlUsd)[0];
          if (pick) {
            setLoadingRange(true);
            setPoolId(pick.poolId);
          }
        }
        setPoolsError(null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setPoolsError("Pool data is temporarily unavailable.");
      })
      .finally(() => setLoadingPools(false));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!poolId) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ poolId, window });
    if (applied) {
      params.set("priceMin", String(applied.priceMin));
      params.set("priceMax", String(applied.priceMax));
    }
    let active = true;
    fetch(`/api/base-stock/range?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as RangeResponse;
        if (!response.ok) throw new Error(body.error ?? "Pool data is temporarily unavailable.");
        return body;
      })
      .then((body) => {
        if (!active) return;
        setRange(body);
        setRangeError(null);
      })
      .catch((error: unknown) => {
        if (!active || (error instanceof DOMException && error.name === "AbortError")) return;
        setRange(null);
        setRangeError(error instanceof Error && error.message && !/https?:/i.test(error.message) ? error.message : "Pool data is temporarily unavailable.");
      })
      .finally(() => {
        if (active) setLoadingRange(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [poolId, window, applied]);

  function chooseToken(next: string) {
    setToken(next);
    setApplied(null);
    setRange(null);
    const same = pools.filter((pool) => pool.token === next);
    const usdc = same.filter((pool) => pool.quote === "USDC");
    const pick = [...(usdc.length ? usdc : same)].sort((left, right) => right.tvlUsd - left.tvlUsd)[0];
    if (pick) setLoadingRange(true);
    setPoolId(pick?.poolId ?? "");
  }

  function checkRange() {
    const priceMin = Number(customMin);
    const priceMax = Number(customMax);
    if (!(priceMin > 0) || !(priceMax > priceMin)) {
      setRangeError("priceMin and priceMax must both be set, and priceMax must be above priceMin");
      return;
    }
    setLoadingRange(true);
    setApplied({ priceMin, priceMax });
  }

  return (
    <BaseDemoView
      pools={pools}
      selectedToken={token}
      selectedPoolId={poolId}
      window={window}
      range={range}
      poolsError={poolsError}
      rangeError={rangeError}
      loadingPools={loadingPools}
      loadingRange={loadingRange}
      customMin={customMin}
      customMax={customMax}
      onToken={chooseToken}
      onPool={(id) => { setApplied(null); setLoadingRange(true); setPoolId(id); }}
      onWindow={(next) => { setLoadingRange(true); setWindow(next); }}
      onCustomMin={setCustomMin}
      onCustomMax={setCustomMax}
      onCheckRange={checkRange}
    />
  );
}

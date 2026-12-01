import { afterEach, describe, expect, it, vi } from "vitest";
import { buildMeteoraDailyAprPoints, clearMeteoraPoolDailyAprCache, DEGRADED_CACHE_TTL_MS, displayedMeteoraHistoryDays, fetchMeteoraPoolDailyApr, inferMeteoraProtocolFeeShare, meteoraDailyFeesNetted, parseMeteoraPoolSnapshot, resolveMeteoraProtocolFeeShare } from "./meteora-daily-apr";

const DAY = 86_400;
const D0 = 1_793_145_600; // 2026-10-28 00:00 UTC
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => clearMeteoraPoolDailyAprCache());

describe("parseMeteoraPoolSnapshot", () => {
  it("reads TVL, base fee (percent → fraction), 24h fee/TVL (percent → APR percent) and creation (ms → s)", () => {
    expect(parseMeteoraPoolSnapshot({ tvl: 1000, pool_config: { base_fee_pct: 0.25, protocol_fee_pct: 10 }, fee_tvl_ratio: { "24h": 0.002 }, created_at: 1_793_157_783_000 }))
      .toEqual({ tvlUsd: 1000, baseFeeRate: 0.0025, protocolFeeShare: 0.1, dayFeeAprPct: 0.73, createdAtSeconds: 1_793_157_783 });
  });
  it("leaves missing or invalid fields null", () => {
    expect(parseMeteoraPoolSnapshot({ tvl: -1, pool_config: null, fee_tvl_ratio: { "24h": "x" } }))
      .toEqual({ tvlUsd: null, baseFeeRate: null, protocolFeeShare: null, dayFeeAprPct: null, createdAtSeconds: null });
  });
});

describe("buildMeteoraDailyAprPoints", () => {
  const days = [0, 1, 2, 3].map((i) => ({ time: D0 + i * DAY, volumeUsd: 1000 * (i + 1), feesUsd: i === 2 ? 0 : 1 }));
  it("drops the creation day and the incomplete current day; zero-fee days are 0 %, not gaps", () => {
    const points = buildMeteoraDailyAprPoints({ days, tvlUsd: 36_500, createdAtSeconds: D0 + 3 * 3600, nowSeconds: D0 + 3 * DAY + 600 });
    expect(points.map((point) => point.date)).toEqual(["2026-10-29", "2026-10-30"]);
    expect(points[0]).toEqual({ time: D0 + DAY, date: "2026-10-29", aprPct: 1, volumeUsd: 2000, tvlUsd: 36_500, feesNetOfProtocol: false });
    expect(points[1]!.aprPct).toBe(0);
  });
  it("without TVL every point has a null APR (volume kept)", () => {
    const points = buildMeteoraDailyAprPoints({ days, tvlUsd: null, createdAtSeconds: null, nowSeconds: D0 + 10 * DAY });
    expect(points).toHaveLength(4);
    expect(points.every((point) => point.aprPct === null && point.tvlUsd === null && point.volumeUsd !== null)).toBe(true);
  });
  it("nets LP fees: published protocol_fees first, else protocol_fee_pct, else leaves fees gross", () => {
    const day = (feesUsd: number, protocolFeesUsd?: number | null) => ({ time: D0, volumeUsd: 10_000, feesUsd, protocolFeesUsd });
    const apr = (input: { feesUsd: number; protocolFeesUsd?: number | null; protocolFeeShare?: number | null }) =>
      buildMeteoraDailyAprPoints({
        days: [day(input.feesUsd, input.protocolFeesUsd)], tvlUsd: 36_500, createdAtSeconds: null, nowSeconds: D0 + 2 * DAY,
        protocolFeeShare: input.protocolFeeShare,
      })[0]!.aprPct;
    // (1 - 0.1) / 36500 * 365 * 100 = 0.9
    expect(apr({ feesUsd: 1, protocolFeesUsd: 0.1 })).toBeCloseTo(0.9, 10);
    // protocol_fees = 0 is a real zero, not a missing value (do not fall back to 5%)
    expect(apr({ feesUsd: 1, protocolFeesUsd: 0, protocolFeeShare: 0.05 })).toBeCloseTo(1, 10);
    // missing protocol_fees: fees * (1 - 0.05) / 36500 * 365 * 100 = 0.95
    expect(apr({ feesUsd: 1, protocolFeesUsd: null, protocolFeeShare: 0.05 })).toBeCloseTo(0.95, 10);
    // neither published: gross 1%
    expect(apr({ feesUsd: 1 })).toBeCloseTo(1, 10);
  });
  it("flags a row net only on published protocol_fees; a reported or inferred share alone stays false (it can understate)", () => {
    const row = (protocolFeesUsd: number | null, protocolFeeShare: number | null) => buildMeteoraDailyAprPoints({
      days: [{ time: D0, volumeUsd: 10_000, feesUsd: 1, protocolFeesUsd }], tvlUsd: 36_500, createdAtSeconds: null,
      nowSeconds: D0 + 2 * DAY, protocolFeeShare,
    })[0]!;
    expect(row(0.1, null)).toMatchObject({ aprPct: expect.closeTo(0.9, 10), feesNetOfProtocol: true });
    // The APR is still netted by the share, but the flag stays false so Plan keeps Meteora's usual 10% cut.
    expect(row(null, 0.05)).toMatchObject({ aprPct: expect.closeTo(0.95, 10), feesNetOfProtocol: false });
    expect(row(0, 0.05)).toMatchObject({ aprPct: expect.closeTo(1, 10), feesNetOfProtocol: true }); // a published zero is real
    expect(row(null, null)).toMatchObject({ aprPct: expect.closeTo(1, 10), feesNetOfProtocol: false });
  });
});


describe("inferMeteoraProtocolFeeShare / resolveMeteoraProtocolFeeShare", () => {
  it("uses the snapshot share when it is in [0, 1], including zero, and does not infer", () => {
    const days = [{ feesUsd: 10, protocolFeesUsd: 2 }];
    expect(resolveMeteoraProtocolFeeShare(0.05, days)).toBe(0.05);
    expect(resolveMeteoraProtocolFeeShare(0, days)).toBe(0);
  });
  it("infers the median protocol share from days that published both fees and protocol_fees", () => {
    expect(inferMeteoraProtocolFeeShare([
      { feesUsd: 10, protocolFeesUsd: 1 },
      { feesUsd: 10, protocolFeesUsd: null },
      { feesUsd: 20, protocolFeesUsd: 4 },
      { feesUsd: 0, protocolFeesUsd: 0 },
    ])).toBeCloseTo(0.15, 10); // median of 0.10 and 0.20
    expect(inferMeteoraProtocolFeeShare([
      { feesUsd: 10, protocolFeesUsd: 0 },
    ])).toBe(0);
    expect(inferMeteoraProtocolFeeShare([
      { feesUsd: 10, protocolFeesUsd: null },
      { feesUsd: 0, protocolFeesUsd: 1 },
    ])).toBeNull();
  });
  it("falls back to the inferred share when the snapshot has no protocol_fee_pct", () => {
    expect(resolveMeteoraProtocolFeeShare(null, [{ feesUsd: 10, protocolFeesUsd: 1 }])).toBeCloseTo(0.1, 10);
    expect(resolveMeteoraProtocolFeeShare(undefined, [{ feesUsd: 10, protocolFeesUsd: null }])).toBeNull();
  });
});

describe("displayedMeteoraHistoryDays / meteoraDailyFeesNetted", () => {
  it("drops the creation day and the incomplete current day, so a missing protocol_fees on today does not flip the series to gross", () => {
    const days = [
      { time: D0, feesUsd: 1, protocolFeesUsd: 0.1 },
      { time: D0 + DAY, feesUsd: 1, protocolFeesUsd: 0.1 },
      { time: D0 + 2 * DAY, feesUsd: 1, protocolFeesUsd: null }, // incomplete today
    ];
    const displayed = displayedMeteoraHistoryDays(days, D0 + 3 * 3600, D0 + 2 * DAY + 600);
    expect(displayed.map((day) => day.time)).toEqual([D0 + DAY]);
    expect(meteoraDailyFeesNetted(displayed, null)).toBe(true);
    expect(meteoraDailyFeesNetted(days, null)).toBe(false); // raw history would be all-or-nothing false
  });
  it("is true for mixed published/missing protocol_fees once a fallback share is supplied", () => {
    const days = [
      { feesUsd: 1, protocolFeesUsd: 0.1 },
      { feesUsd: 1, protocolFeesUsd: null },
    ];
    expect(meteoraDailyFeesNetted(days, null)).toBe(false);
    expect(meteoraDailyFeesNetted(days, 0.1)).toBe(true);
  });
});

describe("fetchMeteoraPoolDailyApr", () => {
  const pool = { tvl: 36_500, pool_config: { base_fee_pct: 0.01 }, fee_tvl_ratio: { "24h": 0.001 }, created_at: (D0 - DAY) * 1000 };
  const history = { data: [{ timestamp: D0, volume: 10_000, fees: 1, protocol_fees: 0.1 }] };
  it("serves days netted only by protocol_fee_pct (no published protocol_fees) flagged not net; published days flagged net", async () => {
    const withPct = { ...pool, created_at: (D0 - 3 * DAY) * 1000, pool_config: { base_fee_pct: 0.01, protocol_fee_pct: 5 } };
    const mixed = { data: [
      { timestamp: D0 - DAY, volume: 10_000, fees: 1, protocol_fees: 0.1 },
      { timestamp: D0, volume: 10_000, fees: 1 },
    ] };
    const fetcher = vi.fn(async (url: string | URL | Request) => json(String(url).includes("/volume/history") ? mixed : withPct));
    const result = await fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY, bypassCache: true });
    const byDate = Object.fromEntries(result.points.map((point) => [point.date, point]));
    expect(byDate["2026-10-27"]).toMatchObject({ aprPct: expect.closeTo(0.9, 10), feesNetOfProtocol: true });
    // Netted by the reported 5% for the chart, but not trusted as net: Plan keeps Meteora's usual 10% cut on it.
    expect(byDate["2026-10-28"]).toMatchObject({ aprPct: expect.closeTo(0.95, 10), feesNetOfProtocol: false });
  });
  it("keeps the volume series when only the pool endpoint fails, and says which source is missing", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => (String(url).includes("/volume/history") ? json(history) : json({}, 503)));
    const result = await fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY, bypassCache: true });
    expect(result.points).toEqual([{ time: D0, date: "2026-10-28", aprPct: null, volumeUsd: 10_000, tvlUsd: null, feesNetOfProtocol: true }]);
    expect(result.sources).toEqual(["https://dlmm.datapi.meteora.ag/pools/{address}/volume/history (daily USD volume and fees)"]);    expect(result.degraded).toBe("the Meteora datapi pool endpoint did not answer (Upstream request failed (503))");
  });
  it("throws a plain error when both endpoints fail", async () => {
    const fetcher = vi.fn(async () => json({}, 429));
    await expect(fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, bypassCache: true }))
      .rejects.toThrow("Meteora datapi did not answer for this pool (pool: Upstream request failed (429); volume history: Upstream request failed (429))");
  });
  it("uses a day's stored TVL, asks the store for the series' UTC day range, and says why when the store cannot be read", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => (String(url).includes("/volume/history") ? json(history) : json(pool)));
    const reader = vi.fn(async () => new Map([["2026-10-28", 10_000]]));
    const stored = await fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY, bypassCache: true, storedTvl: reader });
    expect(reader).toHaveBeenCalledWith("P", "2026-08-01", "2026-10-29");
    expect(stored.points).toEqual([{ time: D0, date: "2026-10-28", aprPct: expect.closeTo(3.285, 10), volumeUsd: 10_000, tvlUsd: 10_000, feesNetOfProtocol: true }]);
    expect(stored.assumptions).toMatch(/1 of 1 days use that day's stored TVL\. Other days use today's TVL/);
    expect(stored.assumptions).toMatch(/Fees are the LP share/);
    const failing = await fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY, bypassCache: true,
      storedTvl: async () => { throw new Error("store down"); } });
    expect(failing.points[0]).toMatchObject({ tvlUsd: 36_500, aprPct: expect.closeTo(0.9, 10) });
    expect(failing.assumptions).toMatch(/no stored daily TVL covers these days \(the stored daily TVL could not be read\)\. Other days use today's TVL/);
  });
  it("days without a stored TVL use today's TVL in the registry unit when the caller supplies it (X3-8)", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => (String(url).includes("/volume/history") ? json(history) : json(pool)));
    const seen: unknown[] = [];
    const result = await fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY, bypassCache: true,
      tvlInRegistryUnit: (snapshot) => { seen.push(snapshot.tvlUsd); return 73_000; } });
    expect(seen).toEqual([36_500]);
    expect(result.points[0]).toMatchObject({ tvlUsd: 73_000, aprPct: expect.closeTo(0.45, 10) });
    // A stored day keeps its stored value (already in the registry unit from X3-7 on).
    const stored = await fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY, bypassCache: true,
      storedTvl: async () => new Map([["2026-10-28", 10_000]]), tvlInRegistryUnit: () => 73_000 });
    expect(stored.points[0]).toMatchObject({ tvlUsd: 10_000 });
  });
  it("caches per pool for an hour", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => (String(url).includes("/volume/history") ? json(history) : json(pool)));
    const options = { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY };
    const first = await fetchMeteoraPoolDailyApr("P", options);
    expect(await fetchMeteoraPoolDailyApr("P", options)).toBe(first);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(first.published).toEqual({ dayFeeApr: 0.365, weekFeeApr: null, monthFeeApr: null });
  });
  it("reuses a degraded answer for one minute only, then asks again", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-01T00:00:00Z") });
    try {
      let storeUp = false;
      const fetcher = vi.fn(async (url: string | URL | Request) => (String(url).includes("/volume/history") ? json(history) : json(pool)));
      const options = { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY,
        storedTvl: async () => { if (!storeUp) throw new Error("store down"); return new Map([["2026-10-28", 10_000]]); } };
      const degraded = await fetchMeteoraPoolDailyApr("Q", options);
      expect(degraded.degraded).toBe("the stored daily TVL could not be read");
      expect(await fetchMeteoraPoolDailyApr("Q", options)).toBe(degraded);
      vi.advanceTimersByTime(DEGRADED_CACHE_TTL_MS);
      storeUp = true;
      const full = await fetchMeteoraPoolDailyApr("Q", options);
      expect(full).not.toBe(degraded);
      expect(full.degraded).toBeUndefined();
      expect(full.points[0]!.tvlUsd).toBe(10_000);
      vi.advanceTimersByTime(DEGRADED_CACHE_TTL_MS);
      expect(await fetchMeteoraPoolDailyApr("Q", options)).toBe(full);
    } finally {
      vi.useRealTimers();
    }
  });
  it("nets every displayed day when only some publish protocol_fees, by inferring the share, and does not let the incomplete day make the caption gross", async () => {
    // No protocol_fee_pct on the snapshot. Two complete days (one with protocol_fees, one without) plus today.
    const pool = { tvl: 36_500, pool_config: { base_fee_pct: 0.01 }, fee_tvl_ratio: { "24h": 0.001 }, created_at: (D0 - DAY) * 1000 };
    const history = { data: [
      { timestamp: D0, volume: 10_000, fees: 1, protocol_fees: 0.1 },
      { timestamp: D0 + DAY, volume: 10_000, fees: 1 },
      { timestamp: D0 + 2 * DAY, volume: 10_000, fees: 1 },
    ] };
    const fetcher = vi.fn(async (url: string | URL | Request) => (String(url).includes("/volume/history") ? json(history) : json(pool)));
    const result = await fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY + 600, bypassCache: true });
    expect(result.points.map((point) => point.date)).toEqual(["2026-10-28", "2026-10-29"]);
    expect(result.points[0]!.aprPct).toBeCloseTo(0.9, 10);
    expect(result.points[1]!.aprPct).toBeCloseTo(0.9, 10); // inferred 10% share, not gross 1%
    expect(result.assumptions).toMatch(/Fees are the LP share/);
    expect(result.assumptions).toMatch(/from the pool's protocol_fee_pct or from days that published protocol_fees/);
    expect(result.assumptions).not.toMatch(/fees are gross/);
  });
  it("keeps a gross caption when no displayed day can be netted and no share can be inferred", async () => {
    const pool = { tvl: 36_500, pool_config: { base_fee_pct: 0.01 }, fee_tvl_ratio: { "24h": 0.001 }, created_at: (D0 - DAY) * 1000 };
    const history = { data: [
      { timestamp: D0, volume: 10_000, fees: 1 },
      { timestamp: D0 + DAY, volume: 10_000, fees: 1 },
    ] };
    const fetcher = vi.fn(async (url: string | URL | Request) => (String(url).includes("/volume/history") ? json(history) : json(pool)));
    const result = await fetchMeteoraPoolDailyApr("P", { fetcher: fetcher as typeof fetch, nowSeconds: D0 + 2 * DAY, bypassCache: true });
    expect(result.points[0]!.aprPct).toBeCloseTo(1, 10);
    expect(result.assumptions).toMatch(/fees are gross/);
    expect(result.assumptions).not.toMatch(/Fees are the LP share/);
  });
});

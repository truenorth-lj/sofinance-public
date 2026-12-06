import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ORCA_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/orca/constants";
import spcxPool from "../../../../packages/engine/src/fixtures/orca-pool-spcx-spcxx.json";
import { orcaPoolDailyApr } from "./daily-apr.server";

const SPEC = ORCA_ALLOWLISTED_POOLS.find((pool) => pool.baseSymbol === "SPCX")!;
const POOL = SPEC.poolAddress;
const DAY = 86_400;
const D0 = 1_796_342_400; // 2026-12-04T00:00Z
const NOW = D0 + 5 * 3_600;
const VOLUMES = [3, 2, 1].map((offset) => [D0 - offset * DAY, 1, 1, 1, 1, 400_000 * (4 - offset)]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const orcaBody = spcxPool as { data: { feeRate: number; protocolFeeRate: number; tvlUsdc: string } };
const TVL = Number(orcaBody.data.tvlUsdc);
const fetcher = (options: { volume?: number; orca?: number; created?: string | null } = {}): typeof fetch => async (input) => {
  const url = String(input);
  if (url.includes("/ohlcv/day")) return json({ data: { attributes: { ohlcv_list: VOLUMES } } }, options.volume ?? 200);
  if (url.includes("geckoterminal.com") && url.endsWith(`/pools/${POOL}`)) {
    return json({ data: { attributes: options.created === null ? {} : { pool_created_at: options.created ?? "2026-06-17T04:03:43Z" } } });
  }
  if (url.includes("orca.so") && url.endsWith(`/pools/${POOL}`)) return options.orca ? json({}, options.orca) : json(spcxPool);
  return json({}, 404);
};
const run = (deps: Parameters<typeof orcaPoolDailyApr>[1] = {}) => orcaPoolDailyApr(POOL, { fetcher: fetcher(), nowSeconds: NOW, ...deps });

describe("orcaPoolDailyApr (read-only, SPCX/SPCXx)", () => {
  it("returns the shared daily series: GeckoTerminal volume x Orca's fee and LP share over today's TVL", async () => {
    const result = await run();
    const fee = orcaBody.data.feeRate / 1_000_000;
    const lp = 1 - orcaBody.data.protocolFeeRate / 10_000;
    expect(result).toMatchObject({ poolId: POOL, feeRate: fee, published: { dayFeeApr: null, weekFeeApr: null, monthFeeApr: null } });
    expect(result!.degraded).toBeUndefined();
    expect(result!.points.map((point) => point.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    // 2026-12-02: $800,000 x fee x LP share over today's TVL, x 365.
    expect(result!.points[1]!.aprPct).toBeCloseTo(((800_000 * fee * lp) / TVL) * 365 * 100, 8);
    expect(result!.points.every((point) => point.feesNetOfProtocol === true)).toBe(true);
    expect(result!.assumptions).toMatch(/every day here is divided by today's TVL/);
    expect(result!.sources.join(" ")).toMatch(/Orca API v2.*ohlcv\/day/);
    expect(result!.assumptions + result!.sources.join(" ")).not.toMatch(/raydium|byreal|meteora/i);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it("drops the creation day when GeckoTerminal says the pool is that young", async () => {
    const result = await run({ fetcher: fetcher({ created: "2026-12-01T10:00:00Z" }) });
    expect(result!.points.map((point) => point.date)).toEqual(["2026-12-02", "2026-12-03"]);
  });

  it("asks GeckoTerminal for the creation time only when it has fewer candles than the window, so an old pool costs one call", async () => {
    const calls: string[] = [];
    const watching = fetcher();
    await run({ fetcher: async (input, init) => { calls.push(String(input)); return watching(input, init); } });
    expect(calls.filter((url) => url.includes("geckoterminal.com") && !url.includes("/ohlcv/"))).toHaveLength(1);
    calls.length = 0;
    const full = [...Array(90)].map((_, i) => [D0 - (i + 1) * DAY, 1, 1, 1, 1, 100]);
    await run({ fetcher: async (input, init) => { calls.push(String(input)); return String(input).includes("/ohlcv/day") ? json({ data: { attributes: { ohlcv_list: full } } }) : watching(input, init); } });
    expect(calls.filter((url) => url.includes("geckoterminal.com"))).toHaveLength(1);
  });

  it("uses stored daily TVL where it exists, and says so", async () => {
    const result = await run({ storedTvl: async () => new Map([["2026-12-02", TVL * 2]]) });
    expect(result!.points.map((point) => point.tvlUsd)).toEqual([TVL, TVL * 2, TVL]);
    expect(result!.assumptions).toMatch(/1 of 3 days use that day's stored TVL/);
    expect(result!.sources.join(" ")).toMatch(/SoFinance store/);
  });

  it("a store that fails is a labelled problem, not a failed series", async () => {
    const result = await run({ storedTvl: async () => { throw new Error("db down"); } });
    expect(result!.points).toHaveLength(3);
    expect(result!.degraded).toMatch(/stored daily TVL could not be read/);
  });

  it("keeps the volume days but no APR when Orca cannot be read, and fails when nothing answers", async () => {
    const partial = await run({ fetcher: fetcher({ orca: 500 }) });
    expect(partial!.degraded).toMatch(/Orca pool fee and TVL could not be read/);
    expect(partial!.points.every((point) => point.aprPct === null && point.volumeUsd !== null)).toBe(true);
    await expect(run({ fetcher: fetcher({ orca: 500, volume: 429 }) })).rejects.toThrow(/did not answer/);
  });

  it("is null for any pool that is not a curated Orca pool", async () => {
    expect(await orcaPoolDailyApr("11111111111111111111111111111111", { fetcher: fetcher(), nowSeconds: NOW })).toBeNull();
  });
});

import type { Connection } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./open.server", async (importOriginal) => ({ ...await importOriginal<typeof import("./open.server")>(), readByrealPool: vi.fn() }));

import liquidityFixture from "../../../../packages/engine/src/protocols/byreal/fixtures/spcx-liquidity-accounts.json";
import { BYREAL_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPool } from "@sofinance/engine/protocols/byreal/layout";
import { readByrealPool, type ByrealPoolSnapshot } from "./open.server";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { BYREAL_LAST_GOOD_MAX_MS, byrealPoolDailyApr, clearByrealPoolDailyAprCache } from "./daily-apr.server";

const ACCOUNTS = liquidityFixture.accounts as Record<string, { owner: string; data: string } | null>;
const SPEC = BYREAL_ALLOWLISTED_POOLS[0]!;
const POOL = SPEC.poolAddress;
const state = decodeByrealPool(Buffer.from(ACCOUNTS[POOL]!.data, "base64"));
const snapshot = (overrides: Partial<ByrealPoolSnapshot["config"]> = {}, tradeFeeRate = 0): ByrealPoolSnapshot => ({
  poolId: POOL, spec: SPEC, state: { ...state, tradeFeeRate },
  config: { protocolFeeRate: 200_000, tradeFeeRate: 50, fundFeeRate: 0, ...overrides },
  tokenProgram0: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", tokenProgram1: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
});

const DAY = 86_400;
const D0 = 1_796_342_400; // 2026-12-04T00:00Z
const NOW = D0 + 5 * 3_600;
const VOLUMES = [3, 2, 1].map((offset) => [D0 - offset * DAY, 1, 1, 1, 1, 400_000 * (4 - offset)]);
const geckoPoolBody = {
  data: {
    attributes: { volume_usd: { h24: "150000" }, reserve_in_usd: "34800", pool_created_at: "2026-11-30T10:00:00Z", base_token_price_usd: "2.17", quote_token_price_usd: "2.17" },
    relationships: { base_token: { data: { id: `solana_${SPEC.mintA}` } }, quote_token: { data: { id: `solana_${SPEC.mintB}` } } },
  },
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fetcher = (options: { volume?: number } = {}): typeof fetch => async (input) => {
  const url = String(input);
  if (url.includes("/ohlcv/day")) return json({ data: { attributes: { ohlcv_list: VOLUMES } } }, options.volume ?? 200);
  if (url.endsWith(`/pools/${POOL}`)) return json(geckoPoolBody);
  return json({}, 404);
};
const connection = () => ({
  getAccountInfo: async () => null,
  getMultipleAccountsInfo: async () => [],
  getTokenAccountBalance: async () => ({ value: { uiAmountString: "8000", uiAmount: 8000 } }),
}) as unknown as Connection;

afterEach(() => {
  vi.mocked(readByrealPool).mockReset();
  clearByrealPoolDailyAprCache();
});
const useSnapshot = () => vi.mocked(readByrealPool).mockResolvedValue(snapshot());
const gate = () => new ThrottleGate({ minSpacingMs: 0, sleep: async () => undefined });
const run = (deps: Parameters<typeof byrealPoolDailyApr>[1] = {}) =>
  byrealPoolDailyApr(POOL, { fetcher: fetcher(), connection: connection(), nowSeconds: NOW, gate: gate(), ...deps });

describe("byrealPoolDailyApr (read-only, SPCX/SPCXx)", () => {
  it("returns the shared daily series: GeckoTerminal volume x the on-chain fee and LP share over today's TVL", async () => {
    useSnapshot();
    const result = await run();
    expect(result).toMatchObject({ poolId: POOL, feeRate: 0.00005, published: { dayFeeApr: null, weekFeeApr: null, monthFeeApr: null } });
    expect(result!.degraded).toBeUndefined();
    // Created 2026-11-30 10:00Z, so the 11-30 candle is the creation day and is dropped.
    expect(result!.points.map((point) => point.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    // 2026-12-02: $800,000 x 0.00005 x 0.8 = $32 over TVL $34,720 (2 vaults x 8,000 x $2.17), x 365.
    expect(result!.points[1]!.aprPct).toBeCloseTo((32 / 34_720) * 365 * 100, 8);
    expect(result!.assumptions).toMatch(/every day here is divided by today's TVL/);
    expect(result!.sources.join(" ")).toMatch(/ohlcv\/day/);
    expect(result!.assumptions + result!.sources.join(" ")).not.toMatch(/raydium|orca|meteora/i);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it("uses stored daily TVL where it exists, and says so", async () => {
    useSnapshot();
    const result = await run({ storedTvl: async () => new Map([["2026-12-02", 69_440]]) });
    expect(result!.points.map((point) => point.tvlUsd)).toEqual([34_720, 69_440, 34_720]);
    expect(result!.assumptions).toMatch(/1 of 3 days use that day's stored TVL/);
    expect(result!.sources.join(" ")).toMatch(/SoFinance store/);
  });

  it("a store that fails is a labelled problem, not a failed series", async () => {
    useSnapshot();
    const result = await run({ storedTvl: async () => { throw new Error("db down"); } });
    expect(result!.points).toHaveLength(3);
    expect(result!.degraded).toMatch(/stored daily TVL could not be read/);
  });

  it("keeps the volume days but no APR when the pool cannot be read, and degrades when nothing answers", async () => {
    vi.mocked(readByrealPool).mockRejectedValue(new Error("rpc 429"));
    const partial = await run();
    expect(partial!.degraded).toMatch(/pool fee and TVL could not be read \(rpc 429\)/);
    expect(partial!.points.every((point) => point.aprPct === null)).toBe(true);
    const empty = await run({ fetcher: fetcher({ volume: 503 }) });
    expect(empty!.points).toEqual([]);
    expect(empty!.stale).toBe(true);
    expect(empty!.degraded).toMatch(/did not answer/);
    expect(empty!.degraded).toMatch(/no daily series to serve/);
  });

  it("returns a degraded empty series on a cold-start GeckoTerminal 429, and names saved history without substituting it", async () => {
    vi.mocked(readByrealPool).mockRejectedValue(new Error("rpc 429"));
    const cold = await run({
      fetcher: fetcher({ volume: 429 }),
      storedHistory: async () => [{
        date: "2026-12-03", capturedAt: "2026-12-03T01:00:00.000Z", status: "ok",
        poolFeeAprPct: 12, highestRangeAprPct: 20, highestRangeId: "standard",
        presets: [], referenceCapitalUsd: 1_000, algorithmVersion: "range-apr-v1", sample: {}, reason: null,
      }],
    });
    expect(cold!.points).toEqual([]);
    expect(cold!.stale).toBe(true);
    expect(cold!.degraded).toMatch(/did not answer/);
    expect(cold!.degraded).toMatch(/saved snapshot/);
    expect(cold!.degraded).toMatch(/not a daily fee series/);
    expect(cold!.sources.join(" ")).toMatch(/saved APR-refresh snapshot history/);
  });

  it("returns the last known good series, marked degraded, when a later GeckoTerminal 429 leaves no pool data or volume", async () => {
    useSnapshot();
    const good = await run();
    expect(good!.degraded).toBeUndefined();
    vi.mocked(readByrealPool).mockRejectedValue(new Error("rpc 429"));
    const fallback = await run({ fetcher: fetcher({ volume: 429 }) });
    expect(fallback!.stale).toBe(true);
    expect(fallback!.degraded).toMatch(/did not answer/);
    expect(fallback!.degraded).toMatch(/last known series/);
    expect(fallback!.points).toEqual(good!.points);
    expect(fallback!.fetchedAt).toBe(good!.fetchedAt);
  });

  it("drops a last-good series older than 48h and returns a degraded empty answer", async () => {
    useSnapshot();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const started = Date.now();
      vi.setSystemTime(started);
      const good = await run();
      expect(good!.points.length).toBeGreaterThan(0);
      vi.mocked(readByrealPool).mockRejectedValue(new Error("rpc 429"));
      vi.setSystemTime(started + BYREAL_LAST_GOOD_MAX_MS + 1);
      const expired = await run({ fetcher: fetcher({ volume: 429 }) });
      expect(expired!.points).toEqual([]);
      expect(expired!.stale).toBe(true);
      expect(expired!.degraded).toMatch(/no daily series to serve/);
      expect(expired!.degraded).not.toMatch(/last known series/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is null for any pool that is not the listed Byreal pool", async () => {
    expect(await byrealPoolDailyApr("11111111111111111111111111111111", { fetcher: fetcher(), connection: connection(), nowSeconds: NOW })).toBeNull();
  });
});

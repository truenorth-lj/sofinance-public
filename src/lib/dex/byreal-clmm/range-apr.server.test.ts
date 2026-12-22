import { PublicKey, type AccountInfo, type Connection } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./open.server", async (importOriginal) => ({ ...await importOriginal<typeof import("./open.server")>(), readByrealPool: vi.fn() }));

import liquidityFixture from "../../../../packages/engine/src/protocols/byreal/fixtures/spcx-liquidity-accounts.json";
import { BYREAL_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPool } from "@sofinance/engine/protocols/byreal/layout";
import { clearPoolRangeAprCache } from "@/lib/pool-range-apr";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { summarizeApr7d } from "@/lib/unified-pools/apr7d";
import { readByrealPool, type ByrealPoolSnapshot } from "./open.server";
import {
  BYREAL_RANGE_APR_ASSUMPTIONS, byrealPoolEconomics, byrealPriceOf, clearByrealRangeAprCache, fetchByrealRangeApr, isAllowlistedByrealPool,
} from "./range-apr.server";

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
const NO_WAIT = { sleep: async (ms: number) => { void ms; } };
const gate = () => new ThrottleGate({ minSpacingMs: 0, sleep: async (ms: number) => { void ms; } });
const PRICE = byrealPriceOf(state.sqrtPriceX64, 6, 8);

const daily = { data: { attributes: { ohlcv_list: [1, 2, 3, 4, 5, 6, 7].map((offset) => [D0 - offset * DAY, 1, 1, 1, 1, 400_000]) } } };
const hourly = {
  data: { attributes: { ohlcv_list: [1, 2, 3, 4, 5, 6, 7].flatMap((offset) => [2, 8, 14, 20].map((hour) => {
    const price = PRICE * (1 + (hour - 11) * 0.00002);
    return [D0 - offset * DAY + hour * 3_600, price, price * 1.00005, price * 0.99995, price, 10];
  })) } },
  meta: { base: { address: SPEC.mintA }, quote: { address: SPEC.mintB } },
};
const geckoPoolBody = {
  data: {
    attributes: { volume_usd: { h24: "150000" }, reserve_in_usd: "34800", base_token_price_usd: "2.17", quote_token_price_usd: "2.17" },
    relationships: { base_token: { data: { id: `solana_${SPEC.mintA}` } }, quote_token: { data: { id: `solana_${SPEC.mintB}` } } },
  },
};

function fakeConnection() {
  const info = (key: PublicKey): AccountInfo<Buffer> | null => {
    const entry = ACCOUNTS[key.toBase58()];
    return entry ? { owner: new PublicKey(entry.owner), data: Buffer.from(entry.data, "base64"), lamports: 1, executable: false, rentEpoch: 0 } : null;
  };
  return {
    getAccountInfo: async (key: PublicKey) => info(key),
    getMultipleAccountsInfo: async (keys: PublicKey[]) => keys.map(info),
    getTokenAccountBalance: async () => ({ value: { uiAmountString: "8000", uiAmount: 8000 } }),
  } as unknown as Connection;
}

function fetcher(options: { gecko?: number; hourly?: number; daily?: number } = {}) {
  const calls: string[] = [];
  const impl: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.includes("/ohlcv/day")) return json(daily, options.daily ?? 200);
    if (url.includes("/ohlcv/hour")) return json(hourly, options.hourly ?? 200);
    if (url.endsWith(`/pools/${POOL}`)) return json(geckoPoolBody, options.gecko ?? 200);
    return json({}, 404);
  };
  return { impl, calls };
}

const run = (f = fetcher(), nowSeconds = NOW) => fetchByrealRangeApr(POOL, {
  fetcher: f.impl, connection: fakeConnection(), nowSeconds, bypassCache: true, retry: NO_WAIT, gate: gate(),
});

afterEach(() => { clearByrealRangeAprCache(); clearPoolRangeAprCache(); vi.mocked(readByrealPool).mockReset(); });
const useSnapshot = (value = snapshot()) => vi.mocked(readByrealPool).mockResolvedValue(value);

describe("byrealPoolEconomics", () => {
  it("maps the on-chain fee, cuts, vaults and TVL onto the shared shape", () => {
    expect(byrealPoolEconomics(snapshot(), { ui0: 8000, ui1: 9000 }, 34_800)).toEqual({
      mintA: SPEC.mintA, mintB: SPEC.mintB, decimalsA: 6, decimalsB: 8,
      // Pool rate 0 falls back to the amm config: 50 / 1e6 = 0.5 bps.
      feeRate: 0.00005, tvlUsd: 34_800, price: PRICE, mintAmountA: 8000, mintAmountB: 9000,
      protocolFeeRate: 200_000, fundFeeRate: 0, weekVolumeUsd: null, dayFeeApr: null, weekFeeApr: null,
    });
    expect(PRICE).toBeGreaterThan(0);
    expect(byrealPoolEconomics(snapshot({}, 100), { ui0: 1, ui1: 1 }, 10)!.feeRate).toBe(0.0001);
  });

  it("returns null instead of guessing when TVL, vaults or the fee are missing", () => {
    expect(byrealPoolEconomics(snapshot(), null, 34_800)).toBeNull();
    expect(byrealPoolEconomics(snapshot(), { ui0: 1, ui1: 1 }, null)).toBeNull();
    expect(byrealPoolEconomics(snapshot(), { ui0: 1, ui1: 1 }, 0)).toBeNull();
    expect(byrealPoolEconomics(snapshot({ tradeFeeRate: 2_000_000 }), { ui0: 1, ui1: 1 }, 10)).toBeNull();
  });

  it("converts sqrt price to token1 per token0 with both decimals", () => {
    expect(byrealPriceOf(2n ** 64n, 6, 6)).toBe(1);
    expect(byrealPriceOf(2n ** 64n, 6, 8)).toBeCloseTo(0.01, 12);
  });
});

describe("fetchByrealRangeApr (read-only, SPCX/SPCXx)", () => {
  it("returns the shared range-APR payload with Byreal economics and liquidity, and the card gets an APR and range", async () => {
    useSnapshot();
    const f = fetcher();
    const payload = await run(f);
    expect(payload).toMatchObject({
      poolId: POOL, protocol: "byreal-clmm", readOnly: true, assumptions: BYREAL_RANGE_APR_ASSUMPTIONS,
      pool: { tickSpacing: 1, tickCurrent: state.tickCurrent, decimalsA: 6, decimalsB: 8, feeRate: 0.00005, tvlUsd: 34_720 }, // 2 vaults x 8,000 x $2.17
      sample: { days: 7, volumeSource: "geckoterminal-daily", occupancySource: "hourly-candles", degraded: false },
    });
    expect(payload.pool.lpFeeFraction).toBeCloseTo(0.8, 12);
    expect(payload.model.avgDailyVolumeUsd).toBe(400_000);
    expect(payload.model.bins).toHaveLength(601);
    expect(payload.presets.length).toBeGreaterThan(0);
    for (const preset of payload.presets) expect(preset.estimate.status).toBe("ok");
    expect(payload.sources.at(-1)).toMatch(/Byreal pool account \+ tick arrays/);
    expect(payload.sources[0]).toMatch(/Byreal pool and fee config/);
    expect(payload.assumptions).not.toMatch(/Raydium|Orca/);
    expect(f.calls.some((url) => url.includes("raydium") || url.includes("orca.so") || url.includes("byreal.io"))).toBe(false);
    expect(JSON.parse(JSON.stringify(payload))).toEqual(payload);
    // What /pools shows: an APR and the highest range, not "No 7-day estimate".
    const card = summarizeApr7d(payload, "byreal-clmm", NOW * 1000);
    expect(card.status).toBe("ready");
    if (card.status === "ready") {
      expect(card.aprPct).toBeGreaterThan(0);
      expect(card.rangeLabel).toBeTruthy();
      expect(card.days).toBe(7);
    }
  });

  it("is degraded (no estimates) when hourly price history is missing", async () => {
    useSnapshot();
    const payload = await run(fetcher({ hourly: 429 }));
    expect(payload.sample.degraded).toBe(true);
    expect(payload.presets.every((preset) => preset.estimate.status === "unavailable")).toBe(true);
  });

  it("degrades (no estimates, no guessed TVL) when GeckoTerminal cannot price the pool and nothing is cached", async () => {
    useSnapshot();
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const payload = await run(fetcher({ gecko: 404 }));
      expect(payload.sample.degraded).toBe(true);
      expect(payload.sample.issues).toContain("pool economics unavailable");
      expect(payload.pool.tvlUsd).toBeNull();
      expect(payload.presets.every((preset) => preset.estimate.status === "unavailable")).toBe(true);
      expect(summarizeApr7d(payload, "byreal-clmm", NOW * 1000).status).toBe("missing");
      expect(log.mock.calls.map((call) => String(call[0]))).toContain("Range APR: pool economics unavailable");
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("degrades on a GeckoTerminal 429 at cold start instead of throwing", async () => {
    useSnapshot();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const payload = await run(fetcher({ gecko: 429 }));
      expect(payload.sample.degraded).toBe(true);
      expect(payload.pool.tvlUsd).toBeNull();
      expect(payload.presets.every((preset) => preset.estimate.status === "unavailable")).toBe(true);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("serves the last good profile, marked delayed, when the pool read fails later (no 503), and says so in the log", async () => {
    useSnapshot();
    const good = await run();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const down = await run(fetcher({ gecko: 503 }), NOW + 20 * 60);
      expect(down.sample).toMatchObject({ degraded: false, priceHistoryStale: true });
      expect(down.sample.issues.some((issue) => /pool data unavailable now; using the profile cached 20 min ago/.test(issue))).toBe(true);
      expect(down.pool.tvlUsd).toBe(good.pool.tvlUsd);
      expect(down.presets.map((preset) => preset.estimate)).toEqual(good.presets.map((preset) => preset.estimate));
      // The card still gets a number, labelled "Data delayed" (a live payload has no freshness, so the flag comes
      // from the sample), timed at the good read the stand-in came from (20 min earlier).
      const card = summarizeApr7d(down, "byreal-clmm", (NOW + 20 * 60) * 1000);
      expect(card.status).toBe("ready");
      expect(down.freshness).toBeUndefined();
      expect(card.freshness).toEqual({ snapshotAt: new Date(NOW * 1000).toISOString(), delayed: true });
      const messages = log.mock.calls.map((call) => String(call[0]));
      expect(messages).toContain("Byreal GeckoTerminal pool read failed");
      expect(messages).toContain("Range APR: pool data unavailable, serving the last good profile");
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/user-agent|authorization|api[-_]?key|secret/i);
    } finally {
      log.mockRestore();
    }
  });

  it("degrades when there is no last good profile, serves last good within 6 h, and degrades again after the bound", async () => {
    useSnapshot();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const cold = await run(fetcher({ gecko: 503 }));
    expect(cold.sample.degraded).toBe(true);
    expect(cold.pool.tvlUsd).toBeNull();
    await run();
    await expect(run(fetcher({ gecko: 503 }), NOW + 5 * 3_600)).resolves.toMatchObject({ sample: { priceHistoryStale: true } });
    const tooOld = await run(fetcher({ gecko: 503 }), NOW + 7 * 3_600);
    expect(tooOld.sample.degraded).toBe(true);
    expect(tooOld.pool.tvlUsd).toBeNull();
    expect(tooOld.presets.every((preset) => preset.estimate.status === "unavailable")).toBe(true);
    vi.restoreAllMocks();
  });

  it("does not let a stand-in profile block the retry: the next ask after the failure window reads fresh data", async () => {
    useSnapshot();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const cached = (f: ReturnType<typeof fetcher>, seconds: number) => {
        vi.setSystemTime(new Date(seconds * 1000));
        return fetchByrealRangeApr(POOL, { fetcher: f.impl, connection: fakeConnection(), nowSeconds: seconds, retry: NO_WAIT, gate: gate() });
      };
      await cached(fetcher(), NOW);
      const down = await cached(fetcher({ gecko: 503 }), NOW + 31 * 60); // the 30 min cache has expired: the read fails, the old profile stands in
      expect(down.sample.priceHistoryStale).toBe(true);
      const again = fetcher();
      const stillStale = await cached(again, NOW + 31 * 60 + 5);
      expect(stillStale.sample.priceHistoryStale).toBe(true); // inside the 15 s window (no hammering of a throttled upstream)
      expect(again.calls).toHaveLength(0);
      const recovered = await cached(again, NOW + 31 * 60 + 20);
      expect(recovered.sample.priceHistoryStale).toBeUndefined();
      expect(again.calls.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  describe("daily candles unavailable (Byreal publishes no 7-day volume)", () => {
    const cached = (f: ReturnType<typeof fetcher>, seconds: number) =>
      fetchByrealRangeApr(POOL, { fetcher: f.impl, connection: fakeConnection(), nowSeconds: seconds, retry: NO_WAIT, gate: gate() });

    it("reuses the last good daily volume (< 48 h), marked delayed, when the daily candles fail and the hourly ones load", async () => {
      useSnapshot();
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        const good = await run();
        const down = await run(fetcher({ daily: 500 }), NOW + 60);
        expect(down.sample).toMatchObject({ degraded: false, priceHistoryStale: true });
        expect(down.sample.issues.some((issue) => /daily volume unavailable now; using the daily volume cached 1 min ago/.test(issue))).toBe(true);
        expect(down.model.avgDailyVolumeUsd).toBe(good.model.avgDailyVolumeUsd);
        expect(down.presets.map((preset) => preset.estimate)).toEqual(good.presets.map((preset) => preset.estimate));
        expect(summarizeApr7d(down, "byreal-clmm", (NOW + 60) * 1000)).toMatchObject({ status: "ready", freshness: { delayed: true } });
        expect(log.mock.calls.map((call) => String(call[0]))).toContain("Range APR: daily volume unavailable");
        expect(JSON.stringify(log.mock.calls)).toMatch(/"protocol":"byreal-clmm".*"status":500/);
      } finally {
        log.mockRestore();
      }
    });

    it("derives the daily volume from the hourly candles when the daily candles fail and there is no last good profile", async () => {
      useSnapshot();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        const payload = await run(fetcher({ daily: 500 }));
        expect(payload.sample).toMatchObject({ degraded: false, volumeSource: "geckoterminal-daily" });
        expect(payload.sample.priceHistoryStale).toBeUndefined();
        expect(payload.sample.issues).toContain("daily candles unavailable; daily volume derived from the hourly candles");
        // 4 hourly candles a day of 10 quote (SPCXx) tokens each, priced at the quote token's USD price from TVL and amounts.
        expect(payload.model.avgDailyVolumeUsd).toBeGreaterThan(0);
        expect(payload.presets.every((preset) => preset.estimate.status === "ok")).toBe(true);
      } finally {
        vi.restoreAllMocks();
      }
    });

    it("does not reuse a last good daily volume older than 48 h", async () => {
      useSnapshot();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(NOW * 1000));
        await cached(fetcher(), NOW);
        vi.setSystemTime(new Date((NOW + 49 * 3_600) * 1000));
        const later = await cached(fetcher({ daily: 500 }), NOW + 49 * 3_600);
        expect(later.sample.issues).toContain("daily candles unavailable; daily volume derived from the hourly candles");
        expect(later.sample.priceHistoryStale).toBeUndefined();
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    });

    it("degrades (no estimates) instead of throwing when daily and hourly candles fail and nothing is cached", async () => {
      useSnapshot();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        const payload = await run(fetcher({ daily: 500, hourly: 500 }));
        expect(payload.sample.degraded).toBe(true);
        expect(payload.sample.issues).toContain("pool volume unavailable");
        expect(payload.presets.every((preset) => preset.estimate.status === "unavailable")).toBe(true);
        expect(summarizeApr7d(payload, "byreal-clmm", NOW * 1000).status).toBe("missing");
      } finally {
        vi.restoreAllMocks();
      }
    });

    it("never caches a volume-less profile for 30 min: the next read after 45 s tries again and recovers", async () => {
      useSnapshot();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(NOW * 1000));
        const broken = await cached(fetcher({ daily: 500, hourly: 500 }), NOW);
        expect(broken.sample.degraded).toBe(true);
        vi.setSystemTime(new Date((NOW + 50) * 1000));
        const recovered = await cached(fetcher(), NOW + 50);
        expect(recovered.sample.degraded).toBe(false);
        expect(recovered.model.avgDailyVolumeUsd).toBe(400_000);
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    });
  });

  it("refuses non-allowlisted pools without any upstream call", async () => {
    const f = fetcher();
    expect(isAllowlistedByrealPool("5MBpNcWTqiWy3pZX17pYfgP2ZxrSkok4naQWLj3XLDLY")).toBe(false);
    await expect(fetchByrealRangeApr("5MBpNcWTqiWy3pZX17pYfgP2ZxrSkok4naQWLj3XLDLY", { fetcher: f.impl })).rejects.toThrow(/allowlisted/);
    expect(f.calls).toHaveLength(0);
  });
});

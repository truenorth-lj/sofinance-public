// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { CBBTC_MINT, HSOL_MINT, WBTC_PORTAL_MINT } from "@/lib/rwa-allowlist";
import { dexDescriptors, SOL_NEED_UNKNOWN_COPY, OPEN_RANGES_UNAVAILABLE, DEPOSIT_MINIMUM_UNAVAILABLE } from "@/lib/dex/client";
import { uniswapV3BaseDescriptor } from "@/lib/dex/uniswap-v3-base/descriptor";
import { NATIVE_ETH, USDC as BASE_USDC } from "@sofinance/engine/protocols/base-cl";
import type { OpenRanges } from "@/lib/dex/client";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import { LocaleProvider } from "@/i18n/locale-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const WALLET = "EweT1111111111111111111111111111111111111111";
const mocks = vi.hoisted(() => ({ runSteps: vi.fn(async () => null), tx: {} as Record<string, unknown>, connected: true }));
vi.mock("../wallet-connection", () => ({ useWalletConnection: () => ({ address: mocks.connected ? WALLET : undefined, connected: mocks.connected, connect: vi.fn(), signTransaction: vi.fn(), signAndSendTransaction: vi.fn() }) }));
vi.mock("../transactions/use-tx-pipeline", () => ({ useTxPipeline: () => ({ status: "idle", locked: false, closeLocked: false, runSteps: mocks.runSteps, retry: vi.fn(), interrupted: null, dismissInterrupted: vi.fn(), ...mocks.tx }) }));

import { RegistryOpenModal } from "./registry-open-modal";
import { APR_UNAVAILABLE, NO_RANGE_FITS_COPY, openInputs, preferredOpenPresetId, presetOptions, NETWORK_FEE_COPY, SOL_REFUSED_COPY } from "./registry-open/registry-open-model";
import { meteoraSameAssetBins } from "@/lib/dex/meteora-dlmm/bin-price";
import { orcaWhirlpoolDescriptor } from "@/lib/dex/orca-whirlpool/descriptor";
import { byrealClmmDescriptor } from "@/lib/dex/byreal-clmm/descriptor";
import { closesInWindow } from "@/lib/range-apr/historical-coverage";
import { historicalPresetBands, sameAssetRangeFor, type SameAssetPairContext } from "@/lib/range-apr/same-asset-presets";

const descriptor = dexDescriptors.descriptorFor("meteora-dlmm")!;
const pool = { key: "solana:met1", poolAddress: "met1", chain: "solana", protocol: "meteora-dlmm", pairLabel: "TSLAx/TSLA", symbolA: "TSLAx", symbolB: "TSLA",
  mintA: "mintA", mintB: "mintB" } as unknown as UnifiedPool;
// The server's ranges (bin ids, inclusive) and an APR payload over the same bounds (bin step 10: ticks = bin id × 10, upper exclusive).
const ranges: OpenRanges = { poolId: "met1", decimals: { mintA: 8, mintB: 8 }, presets: [
  { id: "micro", lowerUnit: -2, upperUnit: 1, units: 4, priceLower: 0.99, priceUpper: 1.01 },
  { id: "standard", lowerUnit: -30, upperUnit: 29, units: 60, priceLower: 0.9, priceUpper: 1.1 },
  { id: "wide", lowerUnit: -100, upperUnit: 99, units: 200, priceLower: 0.5, priceUpper: 1.5 },
] };
const apr = { pool: { tickSpacing: 10 }, sample: { degraded: false }, presets: [
  { id: "micro", tickLower: -20, tickUpper: 20, estimate: { status: "unavailable", reason: "no-volume" } },
  { id: "standard", tickLower: -300, tickUpper: 300, estimate: { status: "ok", aprPct: 12.34, inRangeVolumePct: 80, feesPerDayUsd: 1 } },
] } as unknown as PoolRangeAprPayload;

describe("presetOptions / openInputs", () => {
  it("offers presets up to the descriptor's per-position cap; wider ones say not available to open yet", () => {
    const options = presetOptions(ranges.presets, descriptor, apr);
    expect(options.map((item) => [item.id, item.units, item.available])).toEqual([["micro", 4, true], ["standard", 60, true], ["wide", 200, false]]);
    expect(options[2]!.reason).toBe("Not available to open yet: this range spans 200 bins, and one position holds at most 70.");
    expect(options.map((item) => item.apr)).toEqual([APR_UNAVAILABLE, "Est. APR ~12%", APR_UNAVAILABLE]);
  });
  it("APR reads exactly \"APR unavailable\" when the feed failed or is degraded; never 0% or a guess", () => {
    for (const feed of [null, new Error("Pool volume unavailable"), { ...apr, sample: { degraded: true } } as unknown as PoolRangeAprPayload]) {
      expect(presetOptions(ranges.presets, descriptor, feed).map((item) => item.apr)).toEqual([APR_UNAVAILABLE, APR_UNAVAILABLE, APR_UNAVAILABLE]);
    }
  });
  it("uses the same preset id when live bounds have drifted from the snapshot (price moved)", () => {
    // tickSpacing 1 makes the exact-bound join fail (snapshot was priced on spacing 10); "standard" still has an ok estimate.
    const drifted = { ...apr, pool: { tickSpacing: 1 } } as unknown as PoolRangeAprPayload;
    expect(presetOptions(ranges.presets, descriptor, drifted).map((item) => item.apr)).toEqual([APR_UNAVAILABLE, "Est. APR ~12%", APR_UNAVAILABLE]);
  });
  it("offers native SOL when the descriptor lists it (Meteora / Orca / Raydium), once, even when SOL is a pool token", () => {
    expect(openInputs(pool, descriptor, { a: 8, b: 8 }).map((item) => item.id)).toEqual(["mintA", "mintB", USDC_MINT, USDT_MINT, NATIVE_SOL_MINT]);
    const solPool = openInputs({ ...pool, mintB: NATIVE_SOL_MINT, symbolB: "SOL" }, descriptor, { a: 8, b: 9 });
    expect(solPool.map((item) => item.id)).toEqual(["mintA", NATIVE_SOL_MINT, USDC_MINT, USDT_MINT]);
  });

  it("never offers native SOL when the descriptor does not list it", () => {
    const noSol = { meta: { ...descriptor.meta, depositInputs: { poolTokens: true, extra: [{ id: USDC_MINT, symbol: "USDC", decimals: 6 }] } } };
    const tokens = openInputs({ ...pool, mintB: NATIVE_SOL_MINT, symbolB: "SOL" }, noSol, { a: 8, b: 9 });
    expect(tokens.map((item) => item.id)).toEqual(["mintA", USDC_MINT]);
  });
});

const allRanges = [
  { id: "micro" as const, lowerUnit: -2, upperUnit: 1, units: 4, priceLower: 0.99, priceUpper: 1.01 },
  { id: "tight" as const, lowerUnit: -6, upperUnit: 5, units: 12, priceLower: 0.97, priceUpper: 1.03 },
  { id: "standard" as const, lowerUnit: -30, upperUnit: 29, units: 60, priceLower: 0.9, priceUpper: 1.1 },
  { id: "wide" as const, lowerUnit: -100, upperUnit: 99, units: 200, priceLower: 0.5, priceUpper: 1.5 },
];
const RANKED_TICKS = { micro: [-20, 20], tight: [-60, 60], standard: [-300, 300], wide: [-1000, 1000] } as const;
const rankedApr = (aprs: { micro: number | null; tight: number | null; standard: number | null; wide: number | null }): PoolRangeAprPayload =>
  ({ pool: { tickSpacing: 10 }, sample: { degraded: false }, presets: (["micro", "tight", "standard", "wide"] as const).map((id) => ({
    id, tickLower: RANKED_TICKS[id][0], tickUpper: RANKED_TICKS[id][1],
    estimate: aprs[id] === null ? { status: "unavailable", reason: "no-volume" } : { status: "ok", aprPct: aprs[id], inRangeVolumePct: 50, feesPerDayUsd: 1 },
  })) }) as unknown as PoolRangeAprPayload;

describe("preferredOpenPresetId", () => {
  const options = presetOptions(allRanges, descriptor);
  it("selects Best when that range is available to open", () => {
    expect(preferredOpenPresetId(options, rankedApr({ micro: 41, tight: 44, standard: 17, wide: 5 }))).toBe("tight");
  });
  it("falls back to the first available preset when Best is over the cap or there is no APR", () => {
    expect(preferredOpenPresetId(options, null)).toBe("micro");
    expect(preferredOpenPresetId(options, new Error("Pool volume unavailable"))).toBe("micro");
    expect(preferredOpenPresetId(options, rankedApr({ micro: null, tight: null, standard: null, wide: 99 }))).toBe("micro");
  });
});

let solLamports = "1000000000";
let hourlyFixture: { time: number; close: number }[] | null = null;
let root: Root; let container: HTMLDivElement; let quoteBody: Record<string, unknown>; let calls: { url: string; body: unknown }[];
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  mocks.tx = {}; mocks.runSteps.mockClear(); mocks.connected = true; calls = []; solLamports = "1000000000"; hourlyFixture = null;
  quoteBody = { poolId: "met1", range: { lowerPrice: 0.9, upperPrice: 1.1, units: 60 }, steps: 2, platformFeeRaw: "1000",
    rent: { refundableLamports: "41899840", nonRefundableLamports: "0", tokenAccountLamports: "2039280" },
    sol: { networkFeeLamports: "15000", swapAccountsLamports: "4245880", reserveLamports: "10000000" } };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.startsWith("/api/wallet")) return Response.json({ assets: [{ kind: "native", mint: NATIVE_SOL_MINT, balance: solLamports }, { kind: "token", mint: USDC_MINT, balance: "5000000" }] });
    if (url.startsWith("/api/pool-hourly-closes")) return Response.json({ closes: hourlyFixture ?? [], fetchedAt: "2026-12-07T00:00:00.000Z" });
    return Response.json(quoteBody);
  }));
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const render = async (props: Partial<Parameters<typeof RegistryOpenModal>[0]> = {}) =>
  act(async () => root.render(createElement(RegistryOpenModal, { pool, descriptor, ranges, apr, onClose: vi.fn(), ...props })));
const type = async (value: string) => {
  const input = container.querySelector<HTMLInputElement>("#registry-open-amount")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
};
const openButton = () => container.querySelector<HTMLButtonElement>("[data-testid=registry-open-submit]")!;

describe("RegistryOpenModal", () => {
  it("defaults to parity bounds for both quote and open; unchecking restores the market preset without changing APR", async () => {
    await render({ ranges: { ...ranges, parityUnit: 46054 } });
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox.checked).toBe(true);
    expect(checkbox.parentElement!.textContent).toContain("Center range on the fair price");
    const aprText = container.querySelector('[data-testid="range-apr-headline"]')!.textContent;
    await type("1");
    const latestQuote = () => calls.filter((call) => call.url.endsWith("/quote-open")).at(-1)!.body as { request: { range: unknown } };
    expect(latestQuote().request.range).toEqual({ kind: "units", lower: 46024, upper: 46083 });
    await act(async () => { openButton().click(); });
    const [prepared] = mocks.runSteps.mock.calls[0] as unknown as [{ request: { range: unknown } }];
    expect(prepared.request.range).toEqual(latestQuote().request.range);

    await act(async () => { checkbox.click(); });
    expect(openButton().disabled).toBe(true); // the parity quote cannot authorize a market-centered open
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(checkbox.checked).toBe(false);
    expect(latestQuote().request.range).toEqual({ kind: "preset", presetId: "standard" });
    expect(container.querySelector('[data-testid="range-apr-headline"]')!.textContent).toBe(aprText);
    await act(async () => { openButton().click(); });
    const [market] = mocks.runSteps.mock.calls[1] as unknown as [{ request: { range: unknown } }];
    expect(market.request.range).toEqual({ kind: "preset", presetId: "standard" });

    await act(async () => { checkbox.click(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(latestQuote().request.range).toEqual({ kind: "units", lower: 46024, upper: 46083 });
  });

  it("sends the picked same-asset strategy as the quote range, with the checkbox matching it", async () => {
    const samePool = { ...pool, symbolA: "SPCXx", symbolB: "SPCX", pairLabel: "SPCXx/SPCX", multiplierA: 1, multiplierB: 1 } as UnifiedPool;
    const market = 1.00075;
    const sameApr = { ...apr, pool: { tickSpacing: 10, tickCurrent: 0, currentPrice: market, decimalsA: 8, decimalsB: 6 } } as unknown as PoolRangeAprPayload;
    const context: SameAssetPairContext = {
      marketPriceBPerA: market, fairPriceBPerA: 1, premiumBps: 7.5, tickSpacing: 10,
      decimalsA: 8, decimalsB: 6, tickCurrent: 0, sqrtPriceX64: "1", wrappedSide: "B", plainSymbol: "SPCX", wrappedSymbol: "SPCXx",
    };
    const bins = (strategy: "market-centered" | "fair-centered" | "cover-both", width: "micro" | "standard") =>
      meteoraSameAssetBins({ strategy, width, marketPrice: market, fairPrice: 1, step: 10, decimalsA: 8, decimalsB: 6 });
    await render({ pool: samePool, apr: sameApr });
    const checkbox = container.querySelector<HTMLInputElement>("[data-testid=center-on-fair-price]")!;
    expect(checkbox.checked).toBe(false);
    expect(container.querySelector("[data-testid=same-asset-strategy-cover-both]")!.className).toContain("bg-lemon");
    await type("1");
    const latest = () => (calls.filter((call) => call.url.endsWith("/quote-open")).at(-1)!.body as { request: { range: unknown } }).request.range;
    expect(latest()).toEqual({ kind: "units", ...bins("cover-both", "standard") });

    const pick = async (strategy: "market-centered" | "fair-centered" | "cover-both") => {
      await act(async () => { container.querySelector<HTMLButtonElement>(`[data-testid=same-asset-strategy-${strategy}]`)!.click(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    };
    await pick("market-centered");
    expect(checkbox.checked).toBe(false);
    expect(latest()).toEqual({ kind: "units", ...bins("market-centered", "standard") });
    await pick("fair-centered");
    expect(checkbox.checked).toBe(true);
    expect(latest()).toEqual({ kind: "units", ...bins("fair-centered", "standard") });
    await pick("cover-both");
    expect(checkbox.checked).toBe(false);
    expect(latest()).toEqual({ kind: "units", ...bins("cover-both", "standard") });

    const microApr = rankedApr({ micro: 80, tight: 10, standard: 12, wide: 1 });
    microApr.pool = { ...sameApr.pool } as PoolRangeAprPayload["pool"];
    await render({ pool: samePool, apr: microApr, ranges: { ...ranges, presets: allRanges } });
    expect(container.querySelector("[data-testid=preset-best]")!.textContent).toContain("Micro");
    expect(container.querySelector("[data-testid=same-asset-strategy-cover-both]")!.className).toContain("bg-lemon");
    await type("1");
    expect(latest()).toEqual({ kind: "units", ...bins("cover-both", "micro") });

    for (const tickDescriptor of [orcaWhirlpoolDescriptor, byrealClmmDescriptor]) {
      expect(tickDescriptor.meta.rangeUnit).toBe("tick");
      calls.length = 0;
      await render({ pool: { ...samePool, protocol: tickDescriptor.id }, descriptor: tickDescriptor, apr: sameApr });
      expect(container.querySelector<HTMLInputElement>("[data-testid=center-on-fair-price]")!.checked).toBe(false);
      await type("1");
      const ticks = sameAssetRangeFor(context, "cover-both", "standard")!;
      expect(latest()).toEqual({ kind: "units", lower: ticks.tickLower, upper: ticks.tickUpper });
    }
  });

  it("sends the historical-average range on Meteora, Orca and Byreal when hourly closes exist", async () => {
    const market = 1.00075;
    const samePool = { ...pool, symbolA: "SPCXx", symbolB: "SPCX", pairLabel: "SPCXx/SPCX", multiplierA: 1, multiplierB: 1 } as UnifiedPool;
    const sameApr = { ...apr, pool: { tickSpacing: 10, tickCurrent: 0, currentPrice: market, decimalsA: 8, decimalsB: 6 } } as unknown as PoolRangeAprPayload;
    const context: SameAssetPairContext = {
      marketPriceBPerA: market, fairPriceBPerA: 1, premiumBps: 7.5, tickSpacing: 10,
      decimalsA: 8, decimalsB: 6, tickCurrent: 0, sqrtPriceX64: "1", wrappedSide: "B", plainSymbol: "SPCX", wrappedSymbol: "SPCXx",
    };
    const now = Math.floor(Date.now() / 1000);
    hourlyFixture = Array.from({ length: 100 }, (_, index) => ({ time: now - (index + 1) * 3_600, close: index % 5 === 0 ? 1.02 : 1 }));
    const historical = historicalPresetBands(context, closesInWindow(hourlyFixture, "7d", now))!.standard;
    const historicalBins = meteoraSameAssetBins({
      strategy: "historical-average", width: "standard", marketPrice: market, fairPrice: 1, step: 10,
      decimalsA: 8, decimalsB: 6, priceLower: historical.rawLower, priceUpper: historical.rawUpper, centerPrice: historical.center,
    });
    await render({ pool: samePool, apr: sameApr });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(container.querySelector("[data-testid=same-asset-strategy-historical-average]")!.className).toContain("bg-lemon");
    await type("1");
    const latest = () => (calls.filter((call) => call.url.endsWith("/quote-open")).at(-1)!.body as { request: { range: unknown } }).request.range;
    expect(latest()).toEqual({ kind: "units", lower: historicalBins.lower, upper: historicalBins.upper });
    for (const tickDescriptor of [orcaWhirlpoolDescriptor, byrealClmmDescriptor]) {
      calls.length = 0;
      await render({ pool: { ...samePool, protocol: tickDescriptor.id }, descriptor: tickDescriptor, apr: sameApr });
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      await type("1");
      expect(latest()).toEqual({ kind: "units", lower: historical.tickLower, upper: historical.tickUpper });
    }
  });

  it("keeps the four-bin width with APR unavailable and locks the parity checkbox during a transaction", async () => {
    const props = { ranges: { ...ranges, parityUnit: 0 }, apr: new Error("APR unavailable") };
    await render(props);
    await type("1");
    const quote = calls.filter((call) => call.url.endsWith("/quote-open")).at(-1)!.body as { request: { range: unknown } };
    expect(quote.request.range).toEqual({ kind: "units", lower: -2, upper: 1 });
    mocks.tx = { locked: true };
    await render(props);
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(true);
  });

  it("preserves the existing form for adapters without a parity unit", async () => {
    await render();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it("quotes the default preset through the registry route and shows rent, the 0.1% fee, the wallet fee and SOL reserve notes", async () => {
    await render();
    expect(container.querySelector<HTMLButtonElement>("[data-testid=preset-wide]")!.disabled).toBe(true);
    expect(container.textContent).toContain("Not available to open yet");
    expect(container.textContent).not.toContain(NO_RANGE_FITS_COPY);
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    await act(async () => { select.value = USDC_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("1");
    const quote = calls.find((call) => call.url === "/api/dex/meteora-dlmm/quote-open")!;
    expect(quote.body).toEqual({ request: { poolId: "met1", range: { kind: "preset", presetId: "standard" }, input: { token: USDC_MINT, amountRaw: "1000000" }, slippageBps: 50, owner: WALLET } });
    const costs = container.querySelector("[data-testid=registry-open-costs]")!.textContent!;
    expect(costs).toContain("Position rent: about 0.0419 SOL, refunded when you close the position.");
    expect(costs).toContain("New token-account rent: about 0.0020 SOL");
    expect(costs).toContain("A 0.1% platform fee applies only to the part we swap into the pool tokens");
    expect(costs).toContain("About 0.001 USDC on this open.");
    expect(costs).toContain(NETWORK_FEE_COPY);
    expect(costs).toContain("Your wallet may add a priority fee to each step (often about 0.001–0.002 SOL)");
    expect(costs).not.toContain("Phantom");
    expect(openButton().disabled).toBe(false);
    await act(async () => { openButton().click(); });
    expect(mocks.runSteps).toHaveBeenCalledTimes(1);
    const [first] = mocks.runSteps.mock.calls[0] as unknown as [{ request: unknown; context: unknown }];
    expect(first.request).toEqual({ poolId: "met1", range: { kind: "preset", presetId: "standard" }, input: { token: USDC_MINT, amountRaw: "1000000" }, slippageBps: 50 });
    expect(first.context).toEqual({ step: 1, priorSignatures: [] });
  });

  const pressedIds = () => [...container.querySelectorAll("[aria-label='Price range presets'] button[aria-pressed='true']")]
    .map((button) => button.getAttribute("data-testid"));

  it("opens with Best selected when that range is available, and the headline matches it", async () => {
    await render({
      ranges: { ...ranges, presets: allRanges },
      apr: rankedApr({ micro: 41, tight: 44, standard: 17, wide: 5 }),
    });
    expect(pressedIds()).toEqual(["preset-best"]);
    expect(container.querySelector("[data-testid=best-resolved]")!.textContent).toBe("Tight");
    expect(container.querySelector("[data-testid=range-apr-headline]")!.textContent).toBe("~44%");
    expect(container.querySelector("[data-testid=preset-standard]")!.getAttribute("aria-pressed")).toBe("false");
  });

  it("falls back to the first available preset when Best is disabled or there is no APR", async () => {
    for (const props of [
      { apr: new Error("Pool volume unavailable") as Error },
      { apr: rankedApr({ micro: null, tight: null, standard: null, wide: 99 }) },
    ]) {
      await render(props);
      expect(pressedIds()).toEqual(["preset-micro"]);
      expect(container.querySelector("[data-testid=preset-best]")).toBeNull();
    }
  });

  it("when every preset exceeds the per-position cap, says no range of this pool fits one position", async () => {
    await render({
      ranges: {
        ...ranges,
        presets: [
          { id: "micro", lowerUnit: -80, upperUnit: 79, units: 160, priceLower: 0.8, priceUpper: 1.2 },
          { id: "tight", lowerUnit: -90, upperUnit: 89, units: 180, priceLower: 0.7, priceUpper: 1.3 },
          { id: "standard", lowerUnit: -100, upperUnit: 99, units: 200, priceLower: 0.6, priceUpper: 1.4 },
          { id: "wide", lowerUnit: -150, upperUnit: 149, units: 300, priceLower: 0.4, priceUpper: 1.6 },
        ],
      },
    });
    expect(container.textContent).toContain(NO_RANGE_FITS_COPY);
    expect([...container.querySelectorAll("[role=alert]")].some((node) => node.textContent === NO_RANGE_FITS_COPY)).toBe(true);
    expect(openButton().disabled).toBe(true);
  });

  it("APR feed down with the server's ranges present: every APR reads \"APR unavailable\" and the position can still be opened", async () => {
    await render({ apr: new Error("Pool volume unavailable") });
    expect(container.querySelector("[data-testid=range-apr-headline]")!.textContent).toMatch(/—|Estimating|unavailable/i);
    expect(container.textContent).toContain("Estimate unavailable right now.");
    expect(container.textContent).not.toMatch(/\b0(\.0)?%/);
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    await act(async () => { select.value = USDC_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("1");
    expect(openButton().disabled).toBe(false);
    await act(async () => { openButton().click(); });
    expect(mocks.runSteps).toHaveBeenCalledTimes(1);
  });

  it("ranges the server could not load (5xx): plain words only, no error code, Open disabled", async () => {
    await render({ ranges: new Error(OPEN_RANGES_UNAVAILABLE) });
    const text = container.querySelector("[data-testid=registry-open-ranges-error]")!.textContent;
    expect(text).toBe("We couldn't load this pool right now. Try again in a few minutes.");
    expect(text).not.toMatch(/[A-Z]{2,}_[A-Z_]+/);
    expect(openButton().disabled).toBe(true);
  });

  it("ranges the server can't work out: Open is disabled and the plain reason shows", async () => {
    await render({ ranges: new Error("This Meteora pool account was not found on chain.") });
    expect(container.querySelector("[data-testid=registry-open-ranges-error]")!.textContent)
      .toBe("This pool's price ranges could not be worked out, so it can't be opened right now: This Meteora pool account was not found on chain.");
    expect(openButton().disabled).toBe(true);
  });

  it("near-miss SOL (0.0566 SOL vs about 0.0582 needed) says how much is missing before any open call, with the server's parts", async () => {
    solLamports = "56600000"; // EweT's balance
    await render();
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    await act(async () => { select.value = USDC_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("1");
    expect(container.querySelector("[data-testid=registry-open-sol-short]")!.textContent).toBe(
      "Not enough SOL: this open needs about 0.0582 SOL (rent, network fees, temporary swap accounts and a small reserve), and your wallet has 0.0566 SOL. Add about 0.0016 SOL to open.");
    expect(openButton().disabled).toBe(true);
    expect(calls.some((call) => call.url.endsWith("/open"))).toBe(false);
  });

  it("a quote without SOL parts blocks Open with the plain reason instead of counting the rent only", async () => {
    delete quoteBody.sol;
    await render();
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    await act(async () => { select.value = USDC_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("1");
    expect(container.querySelector("[data-testid=registry-open-sol-unknown]")!.textContent).toBe(SOL_NEED_UNKNOWN_COPY);
    expect(container.querySelector("[data-testid=registry-open-sol-short]")).toBeNull();
    expect(openButton().disabled).toBe(true);
    await act(async () => { openButton().click(); });
    expect(mocks.runSteps).not.toHaveBeenCalled();
  });

  it("a quote that needs a new shared account is blocked with its reason and no Open", async () => {
    quoteBody = { ...quoteBody, blockedReason: "This range needs a shared Meteora account (a bin array) that doesn't exist yet." };
    await render();
    await type("1");
    expect(container.querySelector("[data-testid=registry-open-blocked]")!.textContent).toContain("bin array");
    expect(openButton().disabled).toBe(true);
  });

  it("an amount that would round to 0 in the range's steps greys Open and says the minimum (same rule as Add)", async () => {
    quoteBody = { ...quoteBody, depositMinimum: { token: USDC_MINT, tooSmall: true, minimumRaw: "48336" } };
    await render();
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    await act(async () => { select.value = USDC_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("0.015");
    expect(container.querySelector("[data-testid=registry-open-too-small]")!.textContent)
      .toBe("This amount is too small to add to every price step in this range. Try at least 0.0484 USDC.");
    expect(openButton().disabled).toBe(true);
    await act(async () => { openButton().click(); });
    expect(mocks.runSteps).not.toHaveBeenCalled();
    // A big enough amount (the quote says so) opens normally.
    quoteBody = { ...quoteBody, depositMinimum: { token: USDC_MINT, tooSmall: false, minimumRaw: null } };
    await type("0.06");
    expect(container.querySelector("[data-testid=registry-open-too-small]")).toBeNull();
    expect(openButton().disabled).toBe(false);
  });

  it("the minimum could not be checked (unavailable): Open stays disabled with a plain try-again line", async () => {
    quoteBody = { ...quoteBody, depositMinimum: { token: USDC_MINT, tooSmall: true, minimumRaw: null, quoteChecked: false, unavailable: true } };
    await render();
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    await act(async () => { select.value = USDC_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("1");
    expect(container.querySelector("[data-testid=registry-open-too-small]")!.textContent).toBe(DEPOSIT_MINIMUM_UNAVAILABLE);
    expect(openButton().disabled).toBe(true);
  });

  it("a refused quote shows the server's plain reason", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.startsWith("/api/wallet") ? Response.json({ assets: [] })
      : Response.json({ error: "This range spans 200 bins, but one Meteora position holds at most 70, so it's not available to open yet." }, { status: 400 })));
    await render();
    await type("1");
    expect(container.textContent).toContain("so it's not available to open yet");
    expect(openButton().disabled).toBe(true);
  });

  it("says why SOL is not offered when it is a pool token and the DEX does not take SOL", async () => {
    const noSol = { ...descriptor, meta: { ...descriptor.meta, depositInputs: { poolTokens: true, extra: [{ id: USDC_MINT, symbol: "USDC", decimals: 6 }] } } };
    await render({ descriptor: noSol, pool: { ...pool, mintB: NATIVE_SOL_MINT, symbolB: "SOL" } as UnifiedPool, ranges: { ...ranges, decimals: { mintA: 8, [NATIVE_SOL_MINT]: 9 } } });
    expect(container.querySelector("[data-testid=registry-open-sol]")!.textContent).toBe(SOL_REFUSED_COPY);
    expect([...container.querySelectorAll("#registry-open-token option")].map((o) => o.textContent?.split(" · ")[0])).toEqual(["TSLAx", "USDC"]);
  });

  it("a SOL pool on a DEX that takes SOL offers the wallet's SOL (its SOL balance), posts it as the input, and counts it in the SOL need", async () => {
    await render({ pool: { ...pool, mintB: NATIVE_SOL_MINT, symbolB: "SOL" } as UnifiedPool, ranges: { ...ranges, decimals: { mintA: 8, [NATIVE_SOL_MINT]: 9 } } });
    expect(container.querySelector("[data-testid=registry-open-sol]")).toBeNull();
    expect([...container.querySelectorAll("#registry-open-token option")].map((o) => o.textContent)).toEqual(["TSLAx", "SOL · 1", "USDC · 5", "USDT"]);
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    await act(async () => { select.value = NATIVE_SOL_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("0.95");
    const quote = calls.find((call) => call.url.includes("/quote-open"));
    expect(quote?.body).toMatchObject({ request: { input: { token: NATIVE_SOL_MINT, amountRaw: "950000000" } } });
    // 0.95 SOL deposited + ~0.058 SOL rent, fees and reserve is more than the wallet's 1 SOL.
    expect(container.querySelector("[data-testid=registry-open-sol-short]")!.textContent).toContain("needs about 1.0082 SOL");
    expect(openButton().disabled).toBe(true);
  });

  it("shows the full form without a wallet, with Connect wallet instead of hiding the fields", async () => {
    mocks.connected = false;
    await render();
    expect(container.querySelector("#registry-open-token")).not.toBeNull();
    expect(container.querySelector("#registry-open-amount")).not.toBeNull();
    expect(container.querySelector("[data-testid=preset-best], [data-testid=range-apr-headline]")).not.toBeNull();
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Connect wallet")).toBe(true);
    expect(container.querySelector("[data-testid=registry-open-submit]")).toBeNull();
    expect(container.textContent).not.toContain("Connect your wallet to open a position");
  });

  it("success says opened with a Solscan link; the close button is locked while the wallet is open", async () => {
    mocks.tx = { status: "success", signature: "5".repeat(88) };
    await render();
    expect(container.textContent).toContain("Position opened.");
    expect(container.querySelector("a[href*='solscan.io/tx/']")).not.toBeNull();
    mocks.tx = { status: "wallet", locked: true, closeLocked: true };
    await render();
    expect(container.querySelector<HTMLButtonElement>("button[aria-label=Close]")!.disabled).toBe(true);
  });
});

describe("RegistryOpenModal range-center copy", () => {
  it("keeps fair-price wording for a same-stock pool", async () => {
    await render({ ranges: { ...ranges, parityUnit: 46054 } });
    expect(container.querySelector("input[type=checkbox]")!.parentElement!.textContent).toContain("Center range on the fair price");
  });

  it("uses official-stake-rate wording for SOL/hSOL", async () => {
    await render({
      pool: { ...pool, pairLabel: "SOL/hSOL", symbolA: "SOL", symbolB: "hSOL", mintA: NATIVE_SOL_MINT, mintB: HSOL_MINT } as UnifiedPool,
      ranges: { ...ranges, parityUnit: 46054 },
    });
    const label = container.querySelector("input[type=checkbox]")!.parentElement!.textContent;
    expect(label).toContain("Center range on the official stake rate");
    expect(label).not.toContain("Center range on the fair price");
    expect(label).not.toContain("Center range on the current pool price");
  });

  it("uses current-pool-price wording for cbBTC/WBTC", async () => {
    await render({
      pool: { ...pool, pairLabel: "cbBTC/WBTC", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT } as UnifiedPool,
      ranges: { ...ranges, parityUnit: 46054 },
    });
    const label = container.querySelector("input[type=checkbox]")!.parentElement!.textContent;
    expect(label).toContain("Center range on the current pool price");
    expect(label).not.toContain("Center range on the fair price");
    expect(label).not.toContain("Center range on the official stake rate");
  });
});

describe("RegistryOpenModal in zh-hans", () => {
  it("words the form, costs, fee line and cap reason in zh; English-only parts are names, symbols and numbers", async () => {
    await act(async () => root.render(<LocaleProvider locale="zh-hans"><RegistryOpenModal pool={pool} descriptor={descriptor} ranges={ranges} apr={apr} onClose={vi.fn()} /></LocaleProvider>));
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    await act(async () => { select.value = USDC_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await type("1");
    const text = container.textContent!;
    expect(text).toContain("开仓");
    expect(text).toContain("存入资产");
    expect(text).toContain("确认前请阅读风险说明");
    expect(container.querySelector("a[href='/zh-hans/docs/risks']")!.textContent).toBe("确认前请阅读风险说明");
    expect(text).toContain("暂时无法开仓：此区间跨 200 个 bin，一个仓位最多容纳 70 个。");
    const costs = container.querySelector("[data-testid=registry-open-costs]")!.textContent!;
    expect(costs).toContain("仓位账户租金：约 0.0419 SOL，平仓时退还。");
    expect(costs).toContain("仅对我们兑换成池内代币的部分收取 0.1% 平台费，其余部分不收费。");
    expect(costs).toContain("本次开仓约 0.001 USDC。");
    expect(costs).toContain("网络费由你的钱包设定。");
    expect(costs).toContain("你的钱包会依次请你批准 2 笔交易。");
    // Leftover English words: only names (Meteora, Micro/Standard/Wide, SOL, USDC, TSLA…), APR and bin.
    const words = text.replace(/Meteora|TSLAx|TSLA|USDC|USDT|SOL|APR|Micro|Tight|Standard|Wide|Best|bin|tick/g, " ").match(/[A-Za-z]{3,}/g) ?? [];
    expect(words).toEqual([]);
    expect(text).not.toMatch(/赚|收益|保本|免费|免手续费|零费用/);
  });

  it("prefills 100 for USDC, hides quick picks on SOL, and clears or restores the amount when switching", async () => {
    await render({ pool: { ...pool, mintB: NATIVE_SOL_MINT, symbolB: "SOL" } as UnifiedPool, ranges: { ...ranges, decimals: { mintA: 8, [NATIVE_SOL_MINT]: 9 } } });
    const amount = () => container.querySelector<HTMLInputElement>("#registry-open-amount")!;
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    expect(select.value).toBe(USDC_MINT);
    expect(amount().value).toBe("100");
    expect(container.querySelector("[data-testid=amount-quick-picks]")).not.toBeNull();

    await act(async () => { select.value = NATIVE_SOL_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(amount().value).toBe("");
    expect(container.querySelector("[data-testid=amount-quick-picks]")).toBeNull();

    await act(async () => { select.value = USDC_MINT; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(amount().value).toBe("100");
    expect(container.querySelector("[data-testid=amount-quick-picks]")).not.toBeNull();
  });

  it("keeps the default amount empty on a Base pool when ETH or cbBTC is selected", async () => {
    const cbBtc = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";
    const wbtc = "0x0555E30da8f98308EdB960aa94C0Db47230d2B9c";
    await render({
      descriptor: uniswapV3BaseDescriptor,
      pool: { key: "base:wbtc-cbbtc", poolAddress: "0xbasepool", chain: "base", protocol: "uniswap-v3-base", pairLabel: "WBTC/cbBTC",
        symbolA: "WBTC", symbolB: "cbBTC", mintA: wbtc, mintB: cbBtc } as unknown as UnifiedPool,
      ranges: { poolId: "0xbasepool", decimals: { [wbtc]: 8, [cbBtc]: 8 }, presets: ranges.presets },
    });
    const amount = () => container.querySelector<HTMLInputElement>("#registry-open-amount")!;
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    expect(select.value).toBe(BASE_USDC);
    expect(amount().value).toBe("100");

    await act(async () => { select.value = NATIVE_ETH; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(amount().value).toBe("");
    expect(container.querySelector("[data-testid=amount-quick-picks]")).toBeNull();

    await act(async () => { select.value = cbBtc; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(amount().value).toBe("");
    expect(container.querySelector("[data-testid=amount-quick-picks]")).toBeNull();
  });

  it.each([
    ["meteora-dlmm", descriptor, pool],
    ["orca-whirlpool", orcaWhirlpoolDescriptor, { ...pool, key: "solana:orca1", poolAddress: "orca1", protocol: "orca-whirlpool" } as UnifiedPool],
    ["byreal-clmm", byrealClmmDescriptor, { ...pool, key: "solana:byreal1", poolAddress: "byreal1", protocol: "byreal-clmm" } as UnifiedPool],
  ] as const)("applies a deep-linked preset and prefills the amount only while the input is a USD stablecoin (%s)", async (_id, dex, dexPool) => {
    const tightRanges: OpenRanges = { ...ranges, poolId: dexPool.poolAddress, presets: [
      ...ranges.presets,
      { id: "tight", lowerUnit: -5, upperUnit: 4, units: 10, priceLower: 0.995, priceUpper: 1.005 },
    ] };
    await render({ descriptor: dex, pool: dexPool, ranges: tightRanges, preview: { amount: "50", preset: "tight" } });
    const amount = () => container.querySelector<HTMLInputElement>("#registry-open-amount")!;
    const select = container.querySelector<HTMLSelectElement>("#registry-open-token")!;
    expect(select.value).toBe(USDC_MINT);
    expect(amount().value).toBe("50");
    expect(container.querySelector("[data-testid=preset-tight]")!.getAttribute("aria-pressed")).toBe("true");

    await act(async () => { select.value = "mintA"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(amount().value).toBe("");
    expect(container.querySelector("[data-testid=preset-tight]")!.getAttribute("aria-pressed")).toBe("true");
  });
});


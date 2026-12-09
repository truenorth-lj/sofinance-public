// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Single-transaction suites use wSOL token input (native SOL opens in two steps); the
// flag mock keeps native SOL listed for the quote/preview and switch tests.
const solInputFlag = vi.hoisted(() => ({ enabled: true }));
vi.mock("@/lib/feature-flags", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/feature-flags")>(),
  get SOL_INPUT_ENABLED() { return solInputFlag.enabled; },
}));
import { NATIVE_SOL_MINT, QUOTE_TTL_MS, USDT_MINT } from "@sofinance/engine/ids";
import { LocaleProvider } from "@/i18n/locale-context";
import { HSOL_MINT, SOL_HSOL_CLMM_POOL_ID } from "@/lib/rwa-allowlist";
import { SOL_POOL_NATIVE_INPUT_MESSAGE } from "@/lib/sol-pool-native-input";
import type { OpenPositionQuote } from "@sofinance/engine/open-types";
import { payloadFixture, cardPayloadWithAprs } from "../lib/range-apr/payload.fixture";
import { readSameAssetContext } from "../lib/range-apr/same-asset-detection";
import { closesInWindow } from "../lib/range-apr/historical-coverage";
import { historicalPresetBands, sameAssetRangeFor } from "../lib/range-apr/same-asset-presets";
import { clearPoolRangeAprClientCache } from "./range-apr/pool-range-apr-client";
import { OpenPositionModal } from "./open-position-modal";
import type { OpenPositionPair, useOpenPositionController } from "./use-open-position-controller";
import { QUOTE_ERROR_POLL_PAUSE_MS, RELAY_QUOTE_POLL_MS } from "./use-open-position-controller";

// Browsers quote Jupiter themselves (keyless, per-IP quota), so the modal polls every RELAY_QUOTE_POLL_MS.
const POLL = RELAY_QUOTE_POLL_MS;

const mocks = vi.hoisted(() => ({
  wallet: "wallet",
  controller: null as ReturnType<typeof useOpenPositionController> | null,
  /** Forces the controller's `closeLocked` (a transaction in flight) when set. */
  closeLocked: undefined as boolean | undefined,
}));

vi.mock("./wallet-connection", () => ({
  useWalletConnection: () => ({ address: mocks.wallet, connected: true, connect: vi.fn(), signTransaction: vi.fn() }),
}));

vi.mock("./use-open-position-controller", async (importOriginal) => {
  const original = await importOriginal<typeof import("./use-open-position-controller")>();
  return { ...original, useOpenPositionController: (pair: OpenPositionPair) => {
    const controller = original.useOpenPositionController(pair);
    mocks.controller = mocks.closeLocked === undefined ? controller : { ...controller, closeLocked: mocks.closeLocked };
    return mocks.controller;
  } };
});

const pair: OpenPositionPair = {
  poolAddress: "pool", mintA: "mint-a", mintB: "mint-b", symbolA: "HOODx", symbolB: "HOOD",
  wrappedSymbol: "HOODx", plainSymbol: "HOOD", feeTierBps: 1,
  token2022A: true, token2022B: false, freezeRisk: true,
};

function quote(): OpenPositionQuote {
  return {
    wallet: mocks.wallet, poolId: pair.poolAddress, inputMint: NATIVE_SOL_MINT, inputKind: "token",
    inputDecimals: 9, mintA: pair.mintA, mintB: pair.mintB, decimalsA: 6, decimalsB: 6,
    symbolA: "HOODx", symbolB: "HOOD", feeTierBps: 1, tickSpacing: 1, tickCurrent: 0,
    priceLower: 0.9974, priceUpper: 1.0094, currentPrice: "1", projectedPrice: "1",
    rangePreset: "standard", inRange: true, narrowRange: false, rangeWarning: null,
    minOutA: "64636", minOutB: "56124", requested: "120000000",
    spendA: "60000000", spendB: "60000000", liquidity: "1000",
    amountMaxA: "64636", amountMaxB: "56124", requiredA: "64000", requiredB: "55000",
    toleranceBps: 100, dustA: "636", dustB: "1124",
    resaleInput: "119000000", minimumResaleInput: "118800000", roundtripCostInput: "1000000",
    passesFloor: true, floorBps: 9900, suggestedResaleFloorBps: 9910, maxAmountForFloor: "120000000",
    achievedResaleBps: 9916, warning: "",
    slippageBps: 50,
    routeTouchesTargetPool: false, token2022A: true, token2022B: false,
    freezeRiskA: true, freezeRiskB: false, freezeRisk: true,
    transferFee: false, paused: false, frozen: false, unsupportedExtensions: [],
    maxImpactBps: 500, tickLower: -26, tickUpper: 94,
    rangeSide: "inside", warnings: [], solLamports: "226500000", networkFeeLamportsEstimate: "50000",
    rent: {
      refundableLamports: "7800000", nonRefundableLamports: "1800000",
      positionNftLamports: "2000000", nftAtaLamports: "2000000", personalPositionLamports: "3800000",
      tickArrayLamports: "0", protocolPositionLamports: "1800000",
      tickArrayInitRequired: false, protocolPositionInitRequired: true, tickArrayAccounts: [],
    },
    requiredSolLamports: "139650000", sufficientSol: true, sufficientInput: true,
    feeBps: 0, feeAmount: "0", feeWallet: null, slot: 1,
    fetchedAt: Date.now(), expiresAt: Date.now() + QUOTE_TTL_MS,
  };
}

let root: Root;
let container: HTMLDivElement;
let failQuote: boolean;
let quoteCalls: number;
let deferredQuote: Promise<unknown> | null;
let quoteBodies: Array<Record<string, unknown>>;
let hourlyCloses: { time: number; close: number }[] = [];

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

async function mount() {
  await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose: vi.fn() })); });
  await advance(1);
  await act(async () => { mocks.controller!.changeAmount("0.12"); });
  await advance(450);
}

function signButton() {
  return [...container.querySelectorAll("button")].find((button) => button.textContent === "Create position")!;
}

function assetRow(kind: string, mint: string) {
  return container.querySelector<HTMLElement>(`[data-kind='${kind}'][data-mint='${mint}']`);
}

beforeAll(() => {
  const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void; close?: () => void };
  proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  proto.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});

function roundTripTooltip(input: string) {
  return `Estimated round-trip cost: about 10.00% (assuming you open the position, immediately withdraw, and swap back to ${input}). This conservative estimate includes swap fees, price impact, and slippage tolerance. It does not block signing.`;
}


beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-09T12:00:00Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.wallet = "wallet";
  mocks.controller = null;
  failQuote = false;
  quoteCalls = 0;
  deferredQuote = null;
  quoteBodies = [];
  hourlyCloses = [];
  clearPoolRangeAprClientCache();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/pool-range-apr")) return { ok: true, json: async () => payloadFixture() };
    if (url === "/api/sol-usdc-price") return { ok: true, json: async () => ({ rate: 150 }) };
    if (url === "/api/token-metadata") return { ok: true, json: async () => ({ tokens: {} }) };
    if (url.startsWith("/api/wallet")) return { ok: true, json: async () => ({ assets: [{
      kind: "token", mint: NATIVE_SOL_MINT, decimals: 9, balance: "216474000", eligible: true,
    }] }) };
    if (url === "/api/open-quote") {
      quoteCalls++;
      if (typeof init?.body === "string") quoteBodies.push(JSON.parse(init.body));
      if (deferredQuote) return deferredQuote;
      return { ok: !failQuote, json: async () => failQuote ? { error: "Quote service unavailable" } : quote() };
    }
    if (url.startsWith("/api/pool-hourly-closes")) return { ok: true, json: async () => ({ closes: hourlyCloses, fetchedAt: "2026-10-09T12:00:00.000Z" }) };
    if (url === "/api/open-prepare") return new Promise(() => undefined);
    throw new Error(`Unexpected request: ${url}`);
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("range presets and estimated APR", () => {
  it("sends the default same-asset strategy on the quote and follows the fair-price checkbox", async () => {
    await mount();
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const context = readSameAssetContext(
      { symbolA: pair.symbolA, symbolB: pair.symbolB, multiplierA: 1, multiplierB: 1 },
      payloadFixture(),
    )!;
    // The fixture price is 1:1, so the premium is under 5 bps and the default is market-centred.
    const market = sameAssetRangeFor(context, "market-centered", "standard")!;
    const fair = sameAssetRangeFor(context, "fair-centered", "standard")!;
    expect(checkbox.checked).toBe(false);
    expect(quoteBodies.at(-1)).toMatchObject({
      centerOnParity: false,
      rangePreset: "standard",
      tickLower: market.tickLower,
      tickUpper: market.tickUpper,
    });
    expect(quoteBodies.at(-1)).not.toHaveProperty("minPrice");
    await act(async () => { checkbox.click(); });
    expect(checkbox.checked).toBe(true);
    expect(mocks.controller!.quote).toBeNull();
    await advance(450);
    expect(quoteBodies.at(-1)).toMatchObject({
      centerOnParity: true,
      tickLower: fair.tickLower,
      tickUpper: fair.tickUpper,
    });
    expect(quoteBodies.at(-1)).not.toHaveProperty("minPrice");
    await act(async () => { mocks.controller!.choosePreset("custom"); });
    expect(checkbox.disabled).toBe(true);
  });

  it("sends the historical-average band once three days of hourly closes are in hand", async () => {
    const now = Math.floor(Date.now() / 1000);
    hourlyCloses = Array.from({ length: 80 }, (_, index) => ({ time: now - (index + 1) * 3_600, close: index % 10 === 0 ? 1.01 : 1 }));
    await mount();
    await advance(450);
    const context = readSameAssetContext(
      { symbolA: pair.symbolA, symbolB: pair.symbolB, multiplierA: 1, multiplierB: 1 },
      payloadFixture(),
    )!;
    const band = historicalPresetBands(context, closesInWindow(hourlyCloses, "7d", now))!.standard;
    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox.checked).toBe(false);
    expect(container.querySelector("[data-testid='same-asset-strategy-historical-average']")!.className).toContain("bg-lemon");
    expect(quoteBodies.at(-1)).toMatchObject({
      centerOnParity: false,
      rangePreset: "standard",
      tickLower: band.tickLower,
      tickUpper: band.tickUpper,
    });
    expect(quoteBodies.at(-1)).not.toHaveProperty("minPrice");
  });

  it("drops custom min and max when a preset is chosen again", async () => {
    await mount();
    await advance(450);
    const context = readSameAssetContext(
      { symbolA: pair.symbolA, symbolB: pair.symbolB, multiplierA: 1, multiplierB: 1 },
      payloadFixture(),
    )!;
    const tight = sameAssetRangeFor(context, "market-centered", "tight")!;
    await act(async () => { mocks.controller!.choosePreset("custom"); });
    await act(async () => {
      mocks.controller!.setMinPrice("0.5");
      mocks.controller!.setMaxPrice("0.6");
    });
    await advance(450);
    expect(quoteBodies.at(-1)).toMatchObject({ rangePreset: "custom", minPrice: "0.5", maxPrice: "0.6" });
    const tightButton = container.querySelector<HTMLButtonElement>("[data-testid='preset-tight']")
      ?? [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Tight"));
    await act(async () => { tightButton!.click(); });
    await advance(450);
    const body = quoteBodies.at(-1)!;
    expect(body.rangePreset).toBe("tight");
    expect(body.tickLower).toBe(tight.tickLower);
    expect(body.tickUpper).toBe(tight.tickUpper);
    expect(body.minPrice).toBeUndefined();
    expect(body.maxPrice).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/0\.5|0\.6/);
  });

  const presetButton = (label: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("[aria-label='Price range presets'] button")]
      .find((button) => button.querySelector("span")?.textContent === label)!;

  // `solPrice: false` leaves the typed SOL amount without a USD value. Hand-set layout APRs use
  // cardPayloadWithAprs: the common $1,000 preview basis and nonbinding fee cap; real repricing is tested below.
  const stubApr = (data: ReturnType<typeof payloadFixture>, { solPrice = false } = {}) => {
    const original = fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      url.startsWith("/api/pool-range-apr") ? { ok: true, json: async () => data }
        : url === "/api/sol-usdc-price" && !solPrice ? { ok: false, json: async () => ({ error: "down" }) }
          : original(url, init)));
  };
  const rowLabels = () => [...container.querySelectorAll("[aria-label='Price range presets'] button")].map((b) => b.querySelector("span")?.textContent);

  it("lists Best leftmost, then the remaining candidates narrow to wide, then Custom; Standard stays selected", async () => {
    stubApr(cardPayloadWithAprs({ micro: 10, tight: 38, standard: 20, wide: 5 }));
    await mount();
    expect(rowLabels()).toEqual(["Best", "Micro", "Standard", "Wide", "Custom"]);
    expect(container.querySelector("[data-testid='best-resolved']")!.textContent).toBe("Tight");
    expect(container.querySelector("[data-testid='apr-tight']")!.textContent).toBe("~38%");
    expect(presetButton("Standard").getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("[data-testid='preset-best']")!.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector("[data-testid='range-apr-headline']")!.textContent).toBe("~20%");
  });

  it("clicking Best requests the resolved candidate's own preset ('tight'), so what is signed is what was priced", async () => {
    stubApr(cardPayloadWithAprs({ micro: 10, tight: 38, standard: 20, wide: 5 }));
    await mount();
    await act(async () => { container.querySelector<HTMLButtonElement>("[data-testid='preset-best']")!.click(); });
    await advance(450);
    expect(container.querySelector("[data-testid='preset-best']")!.getAttribute("aria-pressed")).toBe("true");
    // The headline prices the strategy band that will be signed, which is wider than the market preset on this fixture.
    expect(container.querySelector("[data-testid='range-apr-headline']")!.textContent).toBe("~0%");
    const tightBand = sameAssetRangeFor(readSameAssetContext(
      { symbolA: pair.symbolA, symbolB: pair.symbolB, multiplierA: 1, multiplierB: 1 },
      cardPayloadWithAprs({ micro: 10, tight: 38, standard: 20, wide: 5 }),
    )!, "market-centered", "tight")!;
    expect(quoteBodies.at(-1)).toMatchObject({ rangePreset: "tight", tickLower: tightBand.tickLower, tickUpper: tightBand.tickUpper });
    expect(container.textContent).toContain("Best for this pool is Tight");
    expect(container.querySelector("[data-testid='small-amount-narrow-range-hint']")).toBeNull();
  });

  it("hints to try Standard or Wide when the amount is a few USDC and Tight is selected", async () => {
    await mount();
    expect(container.querySelector("[data-testid='small-amount-narrow-range-hint']")).toBeNull();
    await act(async () => { mocks.controller!.changeAmount("0.02"); });
    await act(async () => { mocks.controller!.choosePreset("tight"); });
    await advance(1);
    expect(container.querySelector("[data-testid='small-amount-narrow-range-hint']")!.textContent)
      .toMatch(/Standard or Wide/);
  });

  it("when Standard is the Best pick, the default selection is Best and Standard is not listed twice", async () => {
    stubApr(cardPayloadWithAprs({ micro: 1, tight: 2, standard: 40, wide: 3 }));
    await mount();
    expect(rowLabels()).toEqual(["Best", "Micro", "Tight", "Wide", "Custom"]);
    expect(container.querySelector("[data-testid='preset-best']")!.getAttribute("aria-pressed")).toBe("true");
    expect(quoteBodies.at(-1)).toMatchObject({ rangePreset: "standard" });
  });

  it("re-prices Best for the typed amount after a debounce without hiding ranges", async () => {
    // Flat fixture pool: Micro stays the highest-APR candidate at both a small and a large deposit.
    stubApr(payloadFixture(), { solPrice: true });
    await mount();
    await advance(400);
    expect(container.querySelector("[data-testid='best-resolved']")!.textContent).toBe("Micro");
    expect(container.textContent).toContain("For a ~$18 deposit");
    await act(async () => { mocks.controller!.changeAmount("1500"); });
    await advance(100);
    expect(container.querySelector("[data-testid='best-resolved']")!.textContent).toBe("Micro");
    await advance(400);
    expect(container.querySelector("[data-testid='best-resolved']")!.textContent).toBe("Micro");
    expect(container.textContent).toContain("For a ~$225,000 deposit");
    expect(container.querySelector("[data-testid='preset-tight']")).not.toBeNull();
    expect(container.querySelector("[data-testid='preset-standard']")).not.toBeNull();
    expect(container.querySelector("[data-testid='preset-wide']")).not.toBeNull();
    expect(container.querySelector("[data-testid='lower-amount']")).toBeNull();
    expect(container.textContent).not.toMatch(/doesn't fit|large vs pool liquidity|edge near est\. price impact|Lower the amount to open/);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith("/api/pool-range-apr"))).toHaveLength(1);
  });

  it("still lets the user create a position when the estimate is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/pool-range-apr")) return { ok: false, json: async () => ({ error: "down" }) };
      if (url === "/api/sol-usdc-price") return { ok: true, json: async () => ({ rate: 150 }) };
      if (url.startsWith("/api/wallet")) return { ok: true, json: async () => ({ assets: [{ kind: "token", mint: NATIVE_SOL_MINT, decimals: 9, balance: "216474000", eligible: true }] }) };
      if (url === "/api/open-quote") return { ok: true, json: async () => quote() };
      throw new Error(`Unexpected request: ${url}`);
    }));
    await mount();
    expect(container.textContent).toContain("Estimate unavailable right now");
    expect(rowLabels()).toEqual(["Micro", "Tight", "Standard", "Wide", "Custom"]);
    expect(container.querySelector("[data-testid='preset-best']")).toBeNull();
    expect(signButton().disabled).toBe(false);
  });
});

describe("open-position signing and quote refresh", () => {
  it("shows USDC equivalents for upfront fees and refundable deposits", async () => {
    await mount();
    expect(container.textContent).toContain("0.00965 SOL (≈ 1.4475 USDC)");
    expect(container.textContent).toContain("0.0078 SOL (≈ 1.17 USDC)");
    expect(container.textContent).toContain("0.00005 SOL (≈ 0.0075 USDC)");
  });
  it("shows the protocol fee in the deposited input token", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/pool-range-apr")) return { ok: true, json: async () => payloadFixture() };
      if (url === "/api/sol-usdc-price") return { ok: true, json: async () => ({ rate: 150 }) };
      if (url.startsWith("/api/wallet")) return { ok: true, json: async () => ({ assets: [{
        kind: "native", mint: NATIVE_SOL_MINT, decimals: 9, balance: "216474000", eligible: true,
      }] }) };
      if (url === "/api/open-quote") {
        return { ok: true, json: async () => ({ ...quote(), inputKind: "native", feeBps: 10, feeAmount: "120000", feeWallet: "Fee111111111111111111111111111111111111111" }) };
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    await mount();
    expect(container.textContent).toContain("Protocol fee");
    expect(container.textContent).toContain("0.00012 SOL");
    expect(container.textContent).toContain("The protocol fee is 10 bps of the token you deposit");
  });
  it("enables signing with a fresh quote and explains why Sign is disabled when it is not", async () => {
    await mount();
    expect(signButton().disabled).toBe(false);
    expect(container.textContent).not.toContain("Ready to sign");
    expect(container.textContent).not.toContain("Complete the form to sign");
    await act(async () => { signButton().click(); });
    expect(container.textContent).toContain("Preparing latest transaction");
  });

  it("shows round-trip total cost in the summary and tooltip without disabling Sign", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/wallet")) return { ok: true, json: async () => ({ assets: [{
        kind: "token", mint: NATIVE_SOL_MINT, decimals: 9, balance: "216474000", eligible: true,
      }] }) };
      if (url === "/api/open-quote") {
        quoteCalls++;
        return { ok: true, json: async () => ({
          ...quote(),
          passesFloor: false,
          achievedResaleBps: 9000,
          resaleInput: "108000000",
          roundtripCostInput: "12000000",
          warning: "Conservative immediate resale is 90.00% of input, below the 99.00% floor.",
          warnings: ["Conservative immediate resale is 90.00% of input, below the 99.00% floor."],
        }) };
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    await mount();
    expect(signButton().disabled).toBe(false);
    expect(container.textContent).toContain("Total cost");
    expect(container.textContent).toContain("~10.00%");
    expect(container.textContent).not.toContain("Price impact cap");
    expect(container.textContent).not.toContain("Immediate resale of this position");
    const info = container.querySelector<HTMLButtonElement>('button[aria-label="About Total cost"]')!;
    await act(async () => { info.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    expect(container.querySelector('[role="tooltip"]')?.textContent).toBe(roundTripTooltip("wrapped SOL"));
    expect(container.querySelector('[role="tooltip"]')?.textContent).not.toContain("SOL (wrapped)");
    expect(container.querySelector('[role="tooltip"]')?.classList.contains("bg-char")).toBe(true);
    await act(async () => {
      info.click();
      info.focus();
      info.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    });
    expect(container.querySelector('[role="tooltip"]')).toBeNull();
    expect(container.textContent).not.toContain("Ready to sign");
  });

  it("keeps native SOL as SOL in the round-trip tooltip sentence", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/wallet")) return { ok: true, json: async () => ({ assets: [{
        kind: "native", mint: NATIVE_SOL_MINT, decimals: 9, balance: "216474000", eligible: true,
      }] }) };
      if (url === "/api/open-quote") {
        return { ok: true, json: async () => ({
          ...quote(),
          inputKind: "native",
          passesFloor: false,
          achievedResaleBps: 9000,
          resaleInput: "108000000",
          roundtripCostInput: "12000000",
          warning: "Conservative immediate resale is 90.00% of input, below the 99.00% floor.",
          warnings: ["Conservative immediate resale is 90.00% of input, below the 99.00% floor."],
        }) };
      }
      if (url.startsWith("/api/pool-range-apr")) return { ok: true, json: async () => payloadFixture() };
      if (url === "/api/sol-usdc-price") return { ok: true, json: async () => ({ rate: 150 }) };
      throw new Error(`Unexpected request: ${url}`);
    }));
    await mount();
    expect(container.textContent).toContain("Total cost");
    const info = container.querySelector<HTMLButtonElement>('button[aria-label="About Total cost"]')!;
    await act(async () => { info.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    expect(container.querySelector('[role="tooltip"]')?.textContent).toBe(roundTripTooltip("SOL"));
    expect(container.querySelector('[role="tooltip"]')?.textContent).not.toContain("wrapped");
  });

  it("fetches a new quote every poll interval without waiting for expiry", async () => {
    await mount();
    expect(signButton().disabled).toBe(false);
    await advance(POLL - 1);
    expect(quoteCalls).toBe(1);
    await advance(1);
    expect(quoteCalls).toBe(2);
    expect(signButton().disabled).toBe(false);
    await advance(POLL);
    expect(quoteCalls).toBe(3);
  });

  it("does not poll quotes while the tab is hidden and refreshes once it is visible again", async () => {
    await mount();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await advance(9000);
    expect(quoteCalls).toBe(1);
    hidden.mockReturnValue(false);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(quoteCalls).toBe(2);
    hidden.mockRestore();
  });

  it("pauses background polling for a while after a failed refresh", async () => {
    await mount();
    failQuote = true;
    await advance(POLL);
    expect(quoteCalls).toBe(2);
    await advance(Math.max(0, QUOTE_ERROR_POLL_PAUSE_MS - POLL));
    expect(quoteCalls).toBe(2);
    failQuote = false;
    await advance(POLL);
    expect(quoteCalls).toBe(3);
  });

  it("shows no Freeze risk / Token-2022 chips or generic freeze-authority notes, keeps rent notes and the Risks link", async () => {
    const original = fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => url === "/api/open-quote"
      ? { ok: true, json: async () => ({ ...quote(), warnings: [
        "One or both pool tokens use Token-2022. Transfer-fee and freeze extensions are blocked when currently active; freeze authority may still exist.",
        "A pool mint has a freeze authority. The issuer could freeze accounts later.",
        "This tick range has no protocol position yet; opening pays extra one-time rent that is not returned to you.",
      ] }) }
      : original(url, init)));
    await mount(); // pair: token2022A and freezeRisk are true
    expect(container.textContent).not.toMatch(/Freeze risk|Token-2022|freeze authority|freeze token accounts/i);
    expect(container.textContent).toContain("This tick range has no protocol position yet");
    expect(container.querySelector("a[href='/docs/risks']")!.textContent).toBe("Read risks before you confirm");
    expect(signButton().disabled).toBe(false);
  });

  it("still blocks a paused / frozen / transfer-fee pool asset with the unchanged quote error", async () => {
    const blocked = "Pool asset currently paused, account frozen, transfer fee charged, or has unsupported settings";
    const original = fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => url === "/api/open-quote"
      ? { ok: false, json: async () => ({ error: blocked }) }
      : original(url, init)));
    await mount();
    expect(container.textContent).toContain(blocked);
    expect(signButton().disabled).toBe(true);
  });

  it("lets the user retry a failed refresh without editing a valid amount", async () => {
    await mount();
    failQuote = true;
    await advance(POLL);
    expect(signButton().disabled).toBe(true);
    expect(container.textContent).toContain("Quote service unavailable");
    const retry = [...container.querySelectorAll("button")].find((button) => button.textContent === "Refresh quote");
    expect(retry).toBeDefined();
    failQuote = false;
    await act(async () => { retry!.click(); });
    await advance(450);
    expect(quoteCalls).toBe(3);
    expect(signButton().disabled).toBe(false);
  });

  it("cancels the previous expiry timer when the amount changes", async () => {
    await mount();
    await advance(1000);
    await act(async () => { mocks.controller!.changeAmount(""); });
    await advance(QUOTE_TTL_MS);
    expect(quoteCalls).toBe(1);
    expect(signButton().disabled).toBe(true);
  });

  it("does not refresh or re-enable signing while preparing a transaction", async () => {
    await mount();
    await act(async () => { signButton().click(); });
    await advance(QUOTE_TTL_MS + 1000);
    expect(quoteCalls).toBe(1);
    expect(container.textContent).toContain("Preparing latest transaction");
  });

  it("does not restore an old quote when a cancelled request resolves late", async () => {
    let resolveQuote!: (value: unknown) => void;
    deferredQuote = new Promise((resolve) => { resolveQuote = resolve; });
    await mount();
    expect(mocks.controller!.quoteLoading).toBe(true);
    expect(container.textContent).toContain("Fetching the best price on Jupiter");
    await act(async () => { mocks.controller!.changeAmount(""); });
    await act(async () => { resolveQuote({ ok: true, json: async () => quote() }); });
    expect(mocks.controller!.quote).toBeNull();
    expect(mocks.controller!.quoteLoading).toBe(false);
    expect(container.textContent).not.toContain("Fetching the best price on Jupiter");
    expect(signButton().disabled).toBe(true);
    await advance(QUOTE_TTL_MS + 1000);
    expect(quoteCalls).toBe(1);
  });

  it("does not keep requesting quotes after the modal closes", async () => {
    await mount();
    await act(async () => { root.unmount(); });
    await advance(QUOTE_TTL_MS + 1000);
    expect(quoteCalls).toBe(1);
  });

  it("keeps a fresh quote usable during a slow refresh without overlapping requests", async () => {
    await mount();
    let resolveQuote!: (value: unknown) => void;
    deferredQuote = new Promise((resolve) => { resolveQuote = resolve; });
    await advance(POLL);
    expect(quoteCalls).toBe(2);
    expect(mocks.controller!.quoteLoading).toBe(true);
    expect(signButton().disabled).toBe(false);
    await advance(9000);
    expect(quoteCalls).toBe(2);
    await act(async () => { resolveQuote({ ok: true, json: async () => quote() }); });
    expect(signButton().disabled).toBe(false);
    expect(mocks.controller!.quoteLoading).toBe(false);
  });

  it("disables signing if the last quote expires while a refresh is stalled", async () => {
    await mount();
    deferredQuote = new Promise(() => undefined);
    await advance(POLL);
    await advance(QUOTE_TTL_MS + 1000);
    expect(signButton().disabled).toBe(true);
    expect(quoteCalls).toBe(2);
  });

  it("starts preparation during a background refresh and ignores its late response", async () => {
    await mount();
    const previousQuote = mocks.controller!.quote;
    let resolveQuote!: (value: unknown) => void;
    deferredQuote = new Promise((resolve) => { resolveQuote = resolve; });
    await advance(POLL);
    await act(async () => { signButton().click(); });
    expect(mocks.controller!.submitStage).toBe("preparing");
    expect(mocks.controller!.quoteLoading).toBe(false);
    await act(async () => { resolveQuote({ ok: true, json: async () => quote() }); });
    expect(mocks.controller!.quote).toBe(previousQuote);
    expect(mocks.controller!.quoteError).toBe("");
    await advance(9000);
    expect(quoteCalls).toBe(2);
  });
});

describe("SOL two-step fee copy", () => {
  const solAsset = { kind: "native" as const, mint: NATIVE_SOL_MINT, decimals: 9, balance: "216474000", eligible: true, reason: null };
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());
  const stubWallet = (assets: unknown[]) => {
    const original = fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      url.startsWith("/api/wallet") ? { ok: true, json: async () => ({ assets }) } : original(url, init)));
  };

  it("says both the swap and the open include the 10 bps protocol fee", async () => {
    stubWallet([solAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose: vi.fn() })); });
    await advance(1);
    await act(async () => { mocks.controller!.chooseAsset("native", NATIVE_SOL_MINT); });
    await advance(1);
    expect(container.textContent).toContain(
      "SOL deposits take two wallet approvals: 1/2 swaps your SOL to a pool token, and 2/2 opens the position with exactly what the swap delivered. The 10 bps protocol fee is included in both the swap and the open.",
    );
    expect(container.textContent).not.toContain("the 10 bps protocol fee was already paid in the swap");
    expect(container.textContent).not.toContain("the 10 bps protocol fee is charged inside this swap");
  });

  it("says step 2/2 includes the 10 bps protocol fee when a landed swap receipt is present", async () => {
    stubWallet([solAsset]);
    window.localStorage.setItem(`sofinance:sol-swap-receipt:v1:${mocks.wallet}:${pair.poolAddress}`, JSON.stringify({
      wallet: mocks.wallet, poolId: pair.poolAddress, signature: "1111111111111111111111111111111111111111111111111111111111111111",
      outputMint: pair.mintA, outputSymbol: "HOODx", delivered: "695000", decimals: 6, landedAt: Date.now(),
    }));
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose: vi.fn() })); });
    await advance(1);
    const banner = container.querySelector("[data-testid='pending-sol-swap']")!;
    expect(banner.textContent).toContain("Step 2/2 deposits exactly this amount and includes the 10 bps protocol fee.");
    expect(banner.textContent).not.toContain("the 10 bps protocol fee was already paid in the swap");
    expect(container.textContent).not.toContain("The 10 bps protocol fee is included in both the swap and the open.");
  });
});

describe("temporary SOL input switch (SOL_INPUT_ENABLED = false)", () => {
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const stubWallet = (assets: unknown[]) => {
    const original = fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      url.startsWith("/api/wallet") ? { ok: true, json: async () => ({ assets }) } : original(url, init)));
  };
  const solAsset = { kind: "native", mint: NATIVE_SOL_MINT, decimals: 9, balance: "216474000", eligible: true, reason: null };
  const usdcAsset = { kind: "token", mint: usdc, decimals: 6, balance: "5000000", eligible: true, reason: null };
  beforeEach(() => { solInputFlag.enabled = false; });
  afterEach(() => { solInputFlag.enabled = true; });

  it("shows SOL as an unselectable option with the note and defaults to another token", async () => {
    stubWallet([solAsset, usdcAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose: vi.fn() })); });
    await advance(1);
    const option = assetRow("native", NATIVE_SOL_MINT)!;
    expect(option.getAttribute("aria-disabled")).toBe("true");
    expect(option.closest("button")).toBeNull();
    expect(option.textContent).toContain("SOL deposits are temporarily unavailable");
    expect(assetRow("token", usdc)!.tagName).toBe("BUTTON");
    expect(container.querySelector("[data-testid='sol-input-disabled-note']")!.textContent)
      .toBe("SOL deposits are temporarily unavailable — please use another token.");
    expect(mocks.controller!.inputKind).toBe("token");
    expect(mocks.controller!.inputMint).toBe(usdc);
  });

  it("blocks the action with the SOL note when SOL is the only input in the wallet", async () => {
    stubWallet([solAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose: vi.fn() })); });
    await advance(1);
    expect(mocks.controller!.selectedAsset).toBeNull();
    expect(mocks.controller!.actionDisabled).toBe(true);
    expect(mocks.controller!.walletBlockedReason).toBe("SOL deposits are temporarily unavailable — please use another token.");
  });

  it("leaves SOL selectable and the default unchanged when the switch is on", async () => {
    solInputFlag.enabled = true;
    stubWallet([solAsset, usdcAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose: vi.fn() })); });
    await advance(1);
    expect(assetRow("native", NATIVE_SOL_MINT)!.tagName).toBe("BUTTON");
    expect(container.querySelector("[data-testid='sol-input-disabled-note']")).toBeNull();
    expect(mocks.controller!.inputMint).toBe(usdc);
  });
});

describe("closing", () => {
  it("Escape closes the modal, like its Close button", async () => {
    const onClose = vi.fn();
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose })); });
    await advance(1);
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Escape is ignored while the modal is locked (a transaction is in flight), like the disabled Close button", async () => {
    const onClose = vi.fn();
    mocks.closeLocked = true;
    try {
      await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose })); });
      await advance(1);
      await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
      expect(onClose).not.toHaveBeenCalled();
      expect(container.querySelector<HTMLButtonElement>("button[aria-label='Close create position']")!.disabled).toBe(true);
    } finally {
      mocks.closeLocked = undefined;
    }
  });
});

describe("native SOL on SOL/hSOL vs a stock pool", () => {
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const solAsset = { kind: "native" as const, mint: NATIVE_SOL_MINT, decimals: 9, balance: "216474000", eligible: true, reason: null };
  const wsolAsset = { kind: "token" as const, mint: NATIVE_SOL_MINT, decimals: 9, balance: "100000000", eligible: true, reason: null };
  const usdcAsset = { kind: "token" as const, mint: usdc, decimals: 6, balance: "5000000", eligible: true, reason: null };
  const stubWallet = (assets: unknown[]) => {
    const original = fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      url.startsWith("/api/wallet") ? { ok: true, json: async () => ({ assets }) } : original(url, init)));
  };
  const solHsol: OpenPositionPair = {
    poolAddress: SOL_HSOL_CLMM_POOL_ID, mintA: NATIVE_SOL_MINT, mintB: HSOL_MINT,
    symbolA: "SOL", symbolB: "hSOL", wrappedSymbol: "SOL", plainSymbol: "hSOL",
    feeTierBps: 1, token2022A: false, token2022B: false, freezeRisk: false,
  };
  const stock: OpenPositionPair = {
    poolAddress: "spcx-pool", mintA: "spcx-mint", mintB: "spcxx-mint",
    symbolA: "SPCX", symbolB: "SPCXx", wrappedSymbol: "SPCXx", plainSymbol: "SPCX",
    feeTierBps: 1, token2022A: false, token2022B: false, freezeRisk: false,
  };

  it("disables SOL on the Raydium SOL/hSOL pool and shows the pool-specific hint, leaving wrapped SOL selectable", async () => {
    stubWallet([solAsset, wsolAsset, usdcAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair: solHsol, onClose: vi.fn() })); });
    await advance(1);
    const native = assetRow("native", NATIVE_SOL_MINT)!;
    const wrapped = assetRow("token", NATIVE_SOL_MINT)!;
    expect(native.getAttribute("aria-disabled")).toBe("true");
    expect(native.closest("button")).toBeNull();
    expect(native.textContent).toContain(SOL_POOL_NATIVE_INPUT_MESSAGE);
    expect(wrapped.tagName).toBe("BUTTON");
    expect(container.querySelector("[data-testid='sol-pool-native-input-note']")!.textContent)
      .toBe(SOL_POOL_NATIVE_INPUT_MESSAGE);
    expect(container.querySelector("[data-testid='sol-input-disabled-note']")).toBeNull();
    expect(container.textContent).not.toContain("SOL deposits are temporarily unavailable");
    expect(mocks.controller!.inputKind).toBe("token");
  });

  it("still offers SOL on a stock pool (SPCXx/SPCX)", async () => {
    stubWallet([solAsset, usdcAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair: stock, onClose: vi.fn() })); });
    await advance(1);
    expect(assetRow("native", NATIVE_SOL_MINT)!.tagName).toBe("BUTTON");
    expect(container.querySelector("[data-testid='sol-pool-native-input-note']")).toBeNull();
    expect(container.querySelector("[data-testid='sol-input-disabled-note']")).toBeNull();
  });
});

describe("USDT and unsupported tokens in the shared picker", () => {
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const bonk = "BonkMint1111111111111111111111111111111111";
  const stubWallet = (assets: unknown[]) => {
    const original = fetch as unknown as (url: string, init?: RequestInit) => Promise<unknown>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      url.startsWith("/api/wallet") ? { ok: true, json: async () => ({ assets }) } : original(url, init)));
  };
  const usdcAsset = { kind: "token", mint: usdc, decimals: 6, balance: "5000000", eligible: true, reason: null };
  const usdtAsset = { kind: "token", mint: USDT_MINT, decimals: 6, balance: "2500000", eligible: true, reason: null };
  const bonkAsset = { kind: "token", mint: bonk, decimals: 5, balance: "10", eligible: true, reason: null };

  async function openAssets() {
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-haspopup=dialog]")!.click());
  }

  it("lists USDT as selectable and dims other wallet tokens with Not supported yet", async () => {
    stubWallet([bonkAsset, usdtAsset, usdcAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose: vi.fn() })); });
    await advance(1);
    expect(mocks.controller!.inputMint).toBe(usdc);
    expect(container.textContent).toContain("Asset address and balance source");
    await openAssets();
    const dialog = container.querySelector("dialog")!;
    const usdt = dialog.querySelector<HTMLButtonElement>(`[data-mint="${USDT_MINT}"]`)!;
    expect(usdt.tagName).toBe("BUTTON");
    expect(usdt.textContent).toContain("USDT");
    const blocked = dialog.querySelector<HTMLElement>(`[data-mint="${bonk}"]`)!;
    expect(blocked.tagName).not.toBe("BUTTON");
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
    expect(blocked.getAttribute("title")).toBe("Not supported yet");
    expect(blocked.textContent).toContain("Not supported yet");
    expect(blocked.className).toContain("opacity-60");
    const order = [...dialog.querySelectorAll("[data-mint]")].map((el) => el.getAttribute("data-mint"));
    expect(order.indexOf(USDT_MINT)).toBeLessThan(order.indexOf(bonk));
    expect(order.indexOf(usdc)).toBeLessThan(order.indexOf(bonk));
    await act(async () => blocked.click());
    expect(mocks.controller!.inputMint).toBe(usdc);
    await act(async () => usdt.click());
    expect(mocks.controller!.inputMint).toBe(USDT_MINT);
    expect(container.textContent).toContain(USDT_MINT);
  });

  it("auto-selects USDT when it is the only supported wallet token", async () => {
    stubWallet([bonkAsset, usdtAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose: vi.fn() })); });
    await advance(1);
    expect(mocks.controller!.inputMint).toBe(USDT_MINT);
    expect(mocks.controller!.inputKind).toBe("token");
  });

  it("uses the zh-Hans unsupported label", async () => {
    stubWallet([bonkAsset, usdtAsset]);
    await act(async () => {
      root.render(
        <LocaleProvider locale="zh-hans">
          <OpenPositionModal pair={pair} onClose={vi.fn()} />
        </LocaleProvider>,
      );
    });
    await advance(1);
    expect(container.querySelector(`[data-mint="${bonk}"]`)!.getAttribute("title")).toBe("暂不支持");
  });

  it("Escape closes the asset dialog without closing Create position", async () => {
    const onClose = vi.fn();
    stubWallet([usdtAsset]);
    await act(async () => { root.render(createElement(OpenPositionModal, { pair, onClose })); });
    await advance(1);
    await openAssets();
    expect(container.querySelector("dialog[open]")).toBeTruthy();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(onClose).not.toHaveBeenCalled();
    const dialog = container.querySelector("dialog")!;
    await act(async () => { dialog.close(); dialog.dispatchEvent(new Event("close")); });
    expect(container.querySelector("dialog[open]")).toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

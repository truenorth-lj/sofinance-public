// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareCalcDialog, type ShareCalcPool } from "./share-calc-dialog";
import type { OpenAction } from "./pool-list";
import { CBBTC_MINT, HSOL_MINT, NATIVE_SOL_MINT, WBTC_PORTAL_MINT } from "@/lib/rwa-allowlist";
import { SAME_ASSET_PRICE_MOVE_NOTE, STOCK_PRICE_MOVE_NOTE } from "@/lib/pool-kind-copy";
import { AMZN_LAUNCH_POINTS, AMZN_LAUNCH_POOL, AMZN_LAUNCH_TVL_USD } from "@/lib/amzn-launch-daily-apr.fixture";
import { clearPoolYieldMemory } from "../plan/use-pool-yield";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children),
}));

const POOL = "DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro";
/** $100 a real share (X3 valuation, from the pools snapshot): the default 10 SPCX is the old $1,000 default. */
const SPCX: ShareCalcPool = { poolAddress: POOL, pairLabel: "SPCXx/SPCX", protocol: "raydium-clmm", usdPerShare: 100 };
const STABLE: ShareCalcPool = { poolAddress: POOL, pairLabel: "USDC/USDT", protocol: "raydium-clmm", usdPerShare: 1 };
const DAY = 86_400;
const FIRST_DAY = 1_791_417_600;

/** 8 complete UTC days at a flat 36.5% fee APR (0.1% a day). */
const aprPayload = {
  poolId: POOL,
  points: Array.from({ length: 8 }, (_, i) => ({ time: FIRST_DAY + i * DAY, aprPct: 36.5, volumeUsd: 1_000, tvlUsd: 10_000, feesNetOfProtocol: true })),
  fetchedAt: "2026-12-31T00:00:00.000Z",
};

let node: HTMLDivElement;
let root: Root;
const fetcher = vi.fn();
const text = () => node.textContent ?? "";
const button = (label: string) => [...node.querySelectorAll("button")].find((b) => b.textContent === label)!;

async function render(pool: ShareCalcPool, open: OpenAction, onClose = vi.fn()) {
  await act(async () => root.render(createElement(ShareCalcDialog, { pool, open, onClose })));
  for (let i = 0; i < 60 && !node.querySelector("[data-testid=hodl-vs-pool]"); i++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 15)); });
  }
  return onClose;
}

beforeEach(() => {
  clearPoolYieldMemory();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockReset();
  fetcher.mockImplementation(async () => ({ ok: true, json: async () => aprPayload }));
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.unstubAllGlobals();
});

describe("ShareCalcDialog (counted in the pool's asset, SP-2)", () => {
  it("compares HODL with HODL plus earned shares for a year by default, in SPCX, keeping the pool tokens", async () => {
    await render(SPCX, { kind: "open", onOpen: vi.fn() });
    expect(fetcher.mock.calls.some((call) => String(call[0]) === `/api/pool-daily-apr?poolId=${POOL}`)).toBe(true);
    // One read only: the share price comes with the pool row, no price lookup.
    expect(fetcher).toHaveBeenCalledTimes(1);
    const dialog = node.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("Calculate for SPCXx/SPCX");
    expect(button("1Y").getAttribute("aria-pressed")).toBe("true");
    expect(node.querySelector<HTMLInputElement>('input[aria-label="Amount in SPCX"]')!.value).toBe("10");
    expect(node.querySelector("[data-testid=share-calc-input-usd]")!.textContent).toBe("≈ $1,000.00");
    const cards = node.querySelector("[data-testid=hodl-vs-pool]")!;
    expect(cards.querySelector("h2")!.textContent).toBe("HODL vs. HODL + more shares");
    expect(cards.textContent).toContain("Collect more SPCX while you hold SPCX · 10 SPCX for 365 days");
    expect(cards.querySelector('[aria-label="HODL"]')!.textContent).toContain("10 SPCX");
    // The series' 36.5% is already the LP share (net of Raydium's cut since #551), capped at the pool's real LP fees
    // ($10 a day, so 0.1 SPCX at $100) split with the $10,000 (100 SPCX) already in the pool: 0.1 × 10 ÷ 110 = 0.0090909
    // SPCX the same every day (not compounded), × 365 = 3.3182, minus 1% (0.1 SPCX) to open; keeping the tokens costs nothing.
    expect(cards.querySelector('[aria-label="Difference"]')!.textContent).toContain("+3.2182 SPCX");
    expect(cards.querySelector('[aria-label="HODL + more shares"]')!.textContent).toContain("≈ $1,321.82");
    expect(node.querySelector("[data-testid=share-calc-footnote]")!.textContent)
      .toContain("counted in SPCX: fees net of Raydium's 16% cut, about 1% to open, no swap when you take the pool tokens.");
    expect(text()).not.toMatch(/read-only|per 100 held vs hold|Est\. best APY|Est\. best fee APR|Counted per 100/);
    expect(text()).not.toMatch(/US\$|swap back to USDC/);
  });

  it("re-projects over the chosen horizon", async () => {
    await render(SPCX, { kind: "open", onOpen: vi.fn() });
    await act(async () => button("90D").click());
    expect(node.querySelector('[aria-label="Difference"]')!.textContent).toContain("+0.718182 SPCX"); // 0.0090909 × 90 − 0.1
    expect(text()).toContain("10 SPCX for 90 days");
    expect([...node.querySelectorAll("a")].some((link) => link.textContent?.includes("Full plan"))).toBe(false);
  });

  it("lays the numbers out like a vault page in SPCX: assumptions, returns by horizon, quick amounts", async () => {
    await render(SPCX, { kind: "open", onOpen: vi.fn() });
    const rows = node.querySelector("[data-testid=share-calc-assumptions]")!.textContent!;
    expect(rows).toContain("Est. fee APR ·");
    // Already the LP share, with the fee cap, not compounded: 0.0090909 SPCX a day × 365 ÷ 10 SPCX = 33.18%.
    expect(rows).toContain("Est. fee APR · 7-day avg33.2%");
    expect(rows).not.toContain("Est. LP APY");
    expect(rows).toContain("Protocol cut (already out of the fees)16%");
    expect(rows).toContain("Opening cost (SPCX deposit)−0.1 SPCX");
    expect(rows).toContain("Closing cost (keep tokens)0 SPCX");
    expect(rows).toMatch(/Fees collected\d\.\d{1,4} SPCX/);
    const horizons = node.querySelector('[aria-label="Difference vs HODL by horizon"]')!;
    expect([...horizons.querySelectorAll("dt")].map((dt) => dt.textContent)).toEqual(["30D", "90D", "180D", "1Y"]);
    expect(node.querySelector('svg[role="img"]')!.getAttribute("aria-label")).toBe("Projected value over 365 days, from 10 SPCX to 13.2182 SPCX");
    // Quick amounts are share counts. 100 SPCX ($10K) into a $10K pool takes half the pool's fees.
    expect(["1", "10", "100"].every((label) => button(label))).toBe(true);
    await act(async () => button("100").click());
    expect(node.querySelector<HTMLInputElement>('input[aria-label="Amount in SPCX"]')!.value).toBe("100");
    expect(node.querySelector('[aria-label="Difference"]')!.textContent).toContain("+17.25 SPCX"); // 0.1 × 100 ÷ 200 = 0.05 a day × 365 − 1
  });

  it("shows a free closing step as 0, not −0 (Meteora, keeping the pool tokens)", async () => {
    await render({ poolAddress: POOL, pairLabel: "TSLAx/TSLA", protocol: "meteora-dlmm", usdPerShare: 100 }, { kind: "open", onOpen: vi.fn() });
    const rows = node.querySelector("[data-testid=share-calc-assumptions]")!.textContent!;
    expect(rows).toContain("Opening cost (TSLA deposit)−0.11 TSLA");
    expect(rows).toContain("Closing cost (keep tokens)0 TSLA");
    expect(rows).not.toContain("−0 TSLA");
  });

  it("shows no ≈$ and no fee cap when the share price is unknown (never guessed)", async () => {
    await render({ ...SPCX, usdPerShare: undefined }, { kind: "open", onOpen: vi.fn() });
    expect(node.querySelector("[data-testid=share-calc-input-usd]")).toBeNull();
    expect(node.querySelector("[data-testid=approx-usd]")).toBeNull();
    expect(text()).not.toMatch(/≈ \$/);
    // The APR alone (no split with the pool): 36.5% of 10 SPCX = 0.01 SPCX a day, not compounded, minus 1% to open.
    expect(node.querySelector('[aria-label="Difference"]')!.textContent).toContain("+3.55 SPCX");
    expect(node.querySelector("[data-testid=share-calc-footnote]")!.textContent)
      .toContain("This pool's SPCX price is unknown right now, so fees are not capped at what the pool paid and no dollar value is shown.");
  });

  it("greys the open button with its reason when the pool cannot be opened", async () => {
    await render(SPCX, { kind: "disabled", reason: "Opening is not available yet" });
    const cta = node.querySelector<HTMLButtonElement>("button[aria-label^='Open position in SPCXx/SPCX']")!;
    expect(cta.disabled).toBe(true);
    expect(text()).toContain("Opening is not available yet");
  });

  it("asks for an amount instead of plotting one that does not parse", async () => {
    await render(SPCX, { kind: "open", onOpen: vi.fn() });
    const input = node.querySelector<HTMLInputElement>('input[aria-label="Amount in SPCX"]')!;
    const assign = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { assign.call(input, "abc"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(text()).toContain("Enter an amount in SPCX to see the projection.");
    expect(node.querySelector("[data-testid=hodl-vs-pool]")).toBeNull();
  });

  it("closes itself before starting the open flow, and closes on Escape", async () => {
    const onOpen = vi.fn();
    const onClose = await render(SPCX, { kind: "open", onOpen });
    await act(async () => node.querySelector<HTMLButtonElement>("button[aria-label='Open position in SPCXx/SPCX']")!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onClose.mock.invocationCallOrder[0]!).toBeLessThan(onOpen.mock.invocationCallOrder[0]!);
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("counts the stablecoin pool in USDC", async () => {
    await render(STABLE, { kind: "open", onOpen: vi.fn() });
    expect(node.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe("Calculate for USDC/USDT");
    expect(node.querySelector<HTMLInputElement>('input[aria-label="Amount in USDC"]')!.value).toBe("1000");
    expect(["100", "1K", "10K"].every((label) => button(label))).toBe(true);
    expect(node.querySelector("[data-testid=hodl-vs-pool] h2")!.textContent).toBe("HODL vs. HODL + fees");
    expect(node.querySelector('[aria-label="HODL"]')!.textContent).toContain("1,000 USDC");
  });

  it("shows capped numbers for a short-window small pool (AMZNx/AMZN: 78,551.2% before the fee cap)", async () => {
    fetcher.mockImplementation(async () => ({ ok: true, json: async () => ({ poolId: AMZN_LAUNCH_POOL, points: AMZN_LAUNCH_POINTS, fetchedAt: "2026-11-04T10:21:06.000Z" }) }));
    await render({ poolAddress: AMZN_LAUNCH_POOL, pairLabel: "AMZNx/AMZN", protocol: "raydium-clmm", tvlUsd: AMZN_LAUNCH_TVL_USD, usdPerShare: 220 },
      { kind: "open", onOpen: vi.fn() });
    for (let i = 0; i < 60 && !node.querySelector("[data-testid=share-calc-warning]"); i++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 15)); });
    }
    const warning = node.querySelector("[data-testid=share-calc-warning]")!.textContent;
    expect(warning).toContain("Based on 4 days of data.");
    expect(warning).toContain("Small pool");
    expect(node.querySelector("[data-testid=hodl-vs-pool]")).not.toBeNull();
    expect(node.querySelector("[data-testid=share-calc-assumptions]")).not.toBeNull();
    expect(text()).not.toMatch(/78,551|785,512|7,865/);
    expect(node.querySelector("button[aria-label='Open position in AMZNx/AMZN']")).not.toBeNull();
  });

  it("warns on a small pool and splits its fees with the deposit", async () => {
    // 8 days at 36.5% on a $1,238 pool: $1.24 of fees a day, which 10 SPCX ($1,000) shares with the $1,238 already in.
    const small = { ...aprPayload, points: aprPayload.points.map((point) => ({ ...point, volumeUsd: 495.3, tvlUsd: 1238.25 })) };
    fetcher.mockImplementation(async () => ({ ok: true, json: async () => small }));
    await render({ ...SPCX, tvlUsd: 1238.25 }, { kind: "open", onOpen: vi.fn() });
    expect(node.querySelector("[data-testid=share-calc-warning]")!.textContent).toBe(
      "Small pool: about $1,238 in it. These numbers are capped at the fees this pool actually paid, shared with your deposit. With so little in the pool, a few trades can swing them a lot.");
    expect(node.querySelector("[data-testid=share-calc-footnote]")!.textContent).toContain("Fees are capped at what the pool actually paid, shared with your deposit.");
    expect(node.querySelector('[aria-label="Difference"]')!.textContent).toContain("+1.9193 SPCX"); // 0.0123825 SPCX a day × 1,000 ÷ 2,238.25 × 365 − 0.1
  });

  it("keeps the stock-price footnote for a same-stock pool and for USDC/USDT", async () => {
    for (const pool of [SPCX, STABLE]) {
      await render(pool, { kind: "open", onOpen: vi.fn() });
      const note = node.querySelector("[data-testid=share-calc-footnote]")!.textContent;
      expect(note).toContain(STOCK_PRICE_MOVE_NOTE);
      expect(note).not.toContain("Both tokens track the same asset");
    }
  });

  it("uses same-asset footnote wording for cbBTC/WBTC and SOL/hSOL", async () => {
    const pools: ShareCalcPool[] = [
      { poolAddress: POOL, pairLabel: "cbBTC/WBTC", protocol: "raydium-clmm", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT, usdPerShare: 60_000 },
      { poolAddress: POOL, pairLabel: "SOL/hSOL", protocol: "raydium-clmm", mintA: NATIVE_SOL_MINT, mintB: HSOL_MINT, usdPerShare: 150 },
    ];
    for (const pool of pools) {
      await render(pool, { kind: "open", onOpen: vi.fn() });
      const note = node.querySelector("[data-testid=share-calc-footnote]")!.textContent;
      expect(note).toContain(SAME_ASSET_PRICE_MOVE_NOTE);
      expect(note).not.toContain("The stock's own price");
    }
    await render(pools[0]!, { kind: "open", onOpen: vi.fn() });
    expect(node.querySelector("[data-testid=share-calc-assumptions]")!.textContent).toContain("Opening cost (WBTC deposit)");
    await render(pools[1]!, { kind: "open", onOpen: vi.fn() });
    expect(node.querySelector("[data-testid=share-calc-assumptions]")!.textContent).toContain("Opening cost (hSOL deposit)");
  });
});

/**
 * Never overstate: the DEX's cut comes off again only when the daily rows are not known to be net of it
 * (`feesNetOfProtocol`, #551). Same flat 36.5% series, $10,000 pool, 10 shares at $100, 1Y, not compounded.
 */
describe("ShareCalcDialog: the protocol cut follows the series' net flag", () => {
  const serve = (points: { time: number; aprPct: number; feesNetOfProtocol?: boolean }[]) =>
    fetcher.mockImplementation(async () => ({ ok: true, json: async () => ({ ...aprPayload, points }) }));
  const gross = aprPayload.points.map((point) => ({ time: point.time, aprPct: point.aprPct, volumeUsd: point.volumeUsd, tvlUsd: point.tvlUsd }));
  const TSLA: ShareCalcPool = { poolAddress: POOL, pairLabel: "TSLAx/TSLA", protocol: "meteora-dlmm", usdPerShare: 100 };
  const footnote = () => node.querySelector("[data-testid=share-calc-footnote]")!.textContent!;
  const rows = () => node.querySelector("[data-testid=share-calc-assumptions]")!.textContent!;
  const difference = () => node.querySelector('[aria-label="Difference"]')!.textContent!;

  it("Raydium, net rows: the series as is, 'net of' copy", async () => {
    await render(SPCX, { kind: "open", onOpen: vi.fn() });
    // 0.1 SPCX of LP fees a day × 10 ÷ 110 × 365 − 0.1 to open.
    expect(difference()).toContain("+3.2182 SPCX");
    expect(footnote()).toContain("fees net of Raydium's 16% cut");
    expect(rows()).toContain("Protocol cut (already out of the fees)16%");
  });
  it("Raydium, gross rows (no flag): 84% of the series, 'after' copy", async () => {
    serve(gross);
    await render(SPCX, { kind: "open", onOpen: vi.fn() });
    // 0.084 SPCX a day × 10 ÷ 110 × 365 − 0.1.
    expect(difference()).toContain("+2.6873 SPCX");
    expect(footnote()).toContain("fees after Raydium's 16% cut");
    expect(rows()).toContain("Protocol cut of fees16%");
  });
  it("Raydium, one gross row in the window: the whole window takes the cut (understated, never overstated)", async () => {
    serve(aprPayload.points.map((point, i) => (i === 3 ? { ...point, feesNetOfProtocol: false } : point)));
    await render(SPCX, { kind: "open", onOpen: vi.fn() });
    expect(difference()).toContain("+2.6873 SPCX");
    expect(footnote()).toContain("fees after Raydium's 16% cut");
  });
  it("Meteora, net rows: the series as is, 'net of' copy", async () => {
    await render(TSLA, { kind: "open", onOpen: vi.fn() });
    // 0.1 TSLA a day × 10 ÷ 110 × 365 − 0.11 to open (1% swap + 0.1% platform fee).
    expect(difference()).toContain("+3.2082 TSLA");
    expect(footnote()).toContain("fees net of Meteora's 10% cut");
    expect(rows()).toContain("Protocol cut (already out of the fees)10%");
  });
  it("Meteora, gross fallback rows (protocol fees unknown): 90% of the series, 'after' copy", async () => {
    serve(aprPayload.points.map((point) => ({ ...point, feesNetOfProtocol: false })));
    await render(TSLA, { kind: "open", onOpen: vi.fn() });
    // 0.09 TSLA a day × 10 ÷ 110 × 365 − 0.11.
    expect(difference()).toContain("+2.8764 TSLA");
    expect(footnote()).toContain("fees after Meteora's 10% cut");
    expect(rows()).toContain("Protocol cut of fees10%");
  });
});

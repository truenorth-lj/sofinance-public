// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PositionPerformancePanel } from "./position-performance-panel";
import { WalletConnectionContext, type WalletConnection } from "./wallet-connection";
import fixture from "./__fixtures__/position-performance-sample.json";
import bs58 from "bs58";
import { notifyPositionHistoryChange, readPositionHistoryRefresh } from "@/lib/position-history-refresh";

vi.mock("./pool-daily-apr-panel", () => ({ PoolDailyAprChart: () => null }));
vi.mock("./use-token-metadata", () => ({ useTokenMetadata: () => ({}) }));

const firstMint = fixture.positionMint;
const secondMint = "33333333333333333333333333333333";
const walletA = "11111111111111111111111111111111";
const walletB = "22222222222222222222222222222222";
const position = (positionMint: string) => ({ positionMint, mintA: fixture.mintA, mintB: fixture.mintB });
let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;
let positions: ReturnType<typeof position>[];
let response: typeof fixture;

function render(wallet = walletA, initialMint = "", sharedMint?: string) {
  const connection: WalletConnection = {
    address: wallet, connected: true, connect: vi.fn(), disconnect: vi.fn(), isMobile: false,
    walletsCount: 1, connectionError: "", signTransaction: async (tx) => tx,
  };
  root.render(createElement(WalletConnectionContext.Provider, { value: connection },
    createElement(PositionPerformancePanel, { initialMint, embedded: sharedMint !== undefined, selectedMint: sharedMint })));
}
/** Polls (real timers) until the condition holds, so timing on a slow CI box does not decide the test. */
async function until(condition: () => boolean, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition() && Date.now() < deadline) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
}
async function scan(wallet = walletA, initialMint = "") {
  await act(async () => { render(wallet, initialMint); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
}
async function compute() {
  const button = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.includes("Compute performance"));
  expect(button?.disabled).toBe(false);
  await act(async () => { button!.click(); });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  positions = [position(firstMint), position(secondMint)];
  response = structuredClone(fixture);
  fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () => url.startsWith("/api/wallet?") ? { positions } : url.startsWith("/api/lp-decision/exit-preview?") ? { status: "verified-preview", executable: false, sent: false, recoveryUSDCAtomic: "1000000", recoverySOLLamports: "8580200", localExpiresAt: new Date(Date.now() + 15000).toISOString() } : response }));
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const REMOVED_LABELS = [
  /annualized return/i, /holding-period return/i, /profit \/ loss/i, /total deposited/i,
  /\bHPR\b/, /annualized \(usd\)/i, /\bPnL\b/, /deposited \(usd\)/i,
];
const cardLabels = () => Array.from(container.querySelectorAll('[aria-label="Performance results"] .uppercase')).map((n) => n.textContent ?? "");
function expectReturnCardsRemoved() {
  const text = container.textContent ?? "";
  for (const re of REMOVED_LABELS) expect(text).not.toMatch(re);
}

describe("position performance workflow", () => {
  it("forces a cross-instance history read after broadcast and clears the force-only marker after a complete result", async () => {
    response.truncated = false;
    notifyPositionHistoryChange(firstMint);
    await scan();
    await compute();
    const call = fetchMock.mock.calls.find(([url]) => url.startsWith("/api/position-performance?"))!;
    const params = new URL(call[0], "https://app.test").searchParams;
    expect(params.get("refreshHistory")).toBe("1");
    expect(params.has("historyAfterSignatures")).toBe(false);
    expect(readPositionHistoryRefresh(firstMint)).toBeNull();
  });

  it("retains all required signatures across remounts until the server resolves finalized history", async () => {
    const signatures = [bs58.encode(Buffer.alloc(64, 1)), bs58.encode(Buffer.alloc(64, 2))];
    for (const signature of signatures) notifyPositionHistoryChange(firstMint, signature);
    let resolved = false;
    const original = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation(async (url: string) => url.startsWith("/api/position-performance?")
      ? { ok: true, json: async () => ({ ...response, truncated: !resolved,
        historyFetch: { refreshSignaturesResolved: resolved, canContinue: false } }) } : original(url));
    await scan();
    await compute();
    expect(readPositionHistoryRefresh(firstMint)?.signatures).toEqual(signatures);
    const first = fetchMock.mock.calls.find(([url]) => url.startsWith("/api/position-performance?"))!;
    expect(new URL(first[0], "https://app.test").searchParams.get("historyAfterSignatures")).toBe(signatures.join(","));
    await act(async () => root.unmount());
    root = createRoot(container);
    resolved = true;
    await scan();
    await compute();
    expect(readPositionHistoryRefresh(firstMint)).toBeNull();
  });

  it("cancels an older lookup on trade notification and prevents its response from acknowledging newer signatures", async () => {
    const firstSignature = bs58.encode(Buffer.alloc(64, 1));
    const secondSignature = bs58.encode(Buffer.alloc(64, 2));
    notifyPositionHistoryChange(firstMint, firstSignature);
    let resolveFirst: (value: unknown) => void = () => undefined;
    let firstSignal: AbortSignal | undefined;
    let calls = 0;
    const original = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (!url.startsWith("/api/position-performance?")) return original(url);
      calls++;
      if (calls === 1) {
        firstSignal = options?.signal as AbortSignal;
        return new Promise(resolve => { resolveFirst = resolve; });
      }
      return { ok: true, json: async () => ({ ...response, truncated: true,
        historyFetch: { refreshSignaturesResolved: false, canContinue: false } }) };
    });
    await scan();
    await compute();
    expect(calls).toBe(1);
    await act(async () => notifyPositionHistoryChange(firstMint, secondSignature));
    await until(() => calls === 2);
    expect(firstSignal?.aborted).toBe(true);
    await act(async () => resolveFirst({ ok: true, json: async () => ({ ...response,
      historyFetch: { refreshSignaturesResolved: true } }) }));
    expect(readPositionHistoryRefresh(firstMint)?.signatures).toEqual([firstSignature, secondSignature]);
    const newest = fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/position-performance?")).at(-1)!;
    expect(new URL(newest[0], "https://app.test").searchParams.get("historyAfterSignatures"))
      .toBe([firstSignature, secondSignature].join(","));
  });

  it("does not reload a different selected position when another position changes", async () => {
    await scan();
    await compute();
    const count = fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/position-performance?")).length;
    await act(async () => notifyPositionHistoryChange(secondMint, bs58.encode(Buffer.alloc(64, 3))));
    expect(fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/position-performance?")).length).toBe(count);
  });
  it("selects the first wallet position, keeps an explicit choice and computes that selection", async () => {
    await scan();
    const select = container.querySelector<HTMLSelectElement>("#perf-position")!;
    expect(select.value).toBe(firstMint);
    expect(container.textContent).toContain("Step 1 · Select a position");
    expect(container.textContent).toContain("Step 2 · Compute performance");
    await act(async () => { select.value = secondMint; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(select.value).toBe(secondMint);
    response.positionMint = secondMint;
    await compute();
    expect(fetchMock.mock.calls.some(([url]) => url.includes(`/api/position-performance?positionMint=${secondMint}`))).toBe(true);
    expect(container.textContent).toContain("Performance results");
  });

  it("continues bounded history loading during a view and stops once complete", async () => {
    let calls = 0;
    const original = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
    fetchMock.mockImplementation(async (url: string) => {
      if (!url.startsWith("/api/position-performance?")) return original(url);
      calls++;
      return { ok: true, json: async () => ({ ...response, truncated: calls === 1,
        historyFetch: { txCount: 1, elapsedMs: 1, provider: "default", source: "databaseIncremental", canContinue: calls === 1 } }) };
    });
    await scan();
    await compute();
    expect(calls).toBe(2);
    expect(container.textContent).toContain("Performance results");
  });

  it("bounds automatic loading to five requests and does not retry missing data without progress", async () => {
    for (const canContinue of [true, false]) {
      let calls = 0;
      const original = fetchMock.getMockImplementation() as (url: string) => Promise<unknown>;
      fetchMock.mockImplementation(async (url: string) => {
        if (!url.startsWith("/api/position-performance?")) return original(url);
        calls++;
        return { ok: true, json: async () => ({ ...response, truncated: true,
          historyFetch: { txCount: 1, elapsedMs: 1, provider: "default", source: "databaseIncremental", canContinue } }) };
      });
      await scan();
      await compute();
      expect(calls).toBe(canContinue ? 5 : 1);
    }
  });

  it("preserves a URL mint and resets wallet-bound choices when the wallet changes", async () => {
    await scan(walletA, secondMint);
    expect(container.querySelector<HTMLSelectElement>("#perf-position")!.value).toBe(secondMint);
    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>("#perf-position")!;
      select.value = firstMint;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    positions = [position(secondMint)];
    await scan(walletB);
    expect(container.querySelector<HTMLSelectElement>("#perf-position")!.value).toBe(secondMint);
  });

  it("offers RWA Pairs only after a successful scan with no positions", async () => {
    positions = [];
    await scan();
    expect(container.querySelector('a[href="/pools"]')?.textContent).toContain("Explore pools");
    const button = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.includes("Compute performance"));
    expect(button?.disabled).toBe(true);
  });

  it("does not treat a wallet scan error as an empty wallet", async () => {
    fetchMock.mockRejectedValue(new Error("RPC unavailable"));
    await scan();
    expect(container.querySelector('a[href="/pools"]')).toBeNull();
    expect(container.textContent).toContain("Could not load positions");
  });

  it("shows hours below 24 hours and explains missing TE returns", async () => {
    response.metrics.holdingDays = 0.5;
    response.tokenNative.tokenEquivalent.metrics.deposited = 0;
    response.metrics.depositedRaw = { a: "0", b: "0" };
    response.tokenNative.tokenEquivalent.metrics.holdingPeriodReturnPct = null as unknown as number;
    response.tokenNative.tokenEquivalent.metrics.annualizedReturnPct = null as unknown as number;
    response.tokenNative.tokenEquivalent.metrics.feeOnlyAprPct = null as unknown as number;
    await scan();
    await compute();
    expect(container.textContent).toContain("Holding hours");
    expect(container.textContent).toContain("12.00 hr");
    expect(container.textContent).toContain("No positive deposit amount");
    expect(container.textContent).toContain("No deposit history was found");
    expect(container.textContent).not.toContain(`${response.tokenNative.tokenEquivalent.metrics.pnl.toPrecision(6)} ${response.tokenNative.tokenEquivalent.baseSymbol}`);
    expect(container.textContent).not.toContain("Amounts shown in");
    expect(container.textContent).toContain("Position assets");

  });

  it("shows days at 24 hours and displays known zero returns as zero", async () => {
    response.metrics.holdingDays = 1;
    response.tokenNative.tokenEquivalent.metrics.holdingPeriodReturnPct = 0;
    response.tokenNative.tokenEquivalent.metrics.annualizedReturnPct = 0;
    response.tokenNative.tokenEquivalent.metrics.feeOnlyAprPct = 0;
    await scan();
    await compute();
    expect(container.textContent).toContain("Holding days");
    expect(container.textContent).toContain("1.00 days");
    expect(container.textContent).toContain("0.00%");
    expect(container.textContent).not.toContain("No positive deposit amount");
  });
  it("hides the return / PnL / deposited cards in token-equivalent mode and keeps the other cards", async () => {
    await scan();
    await compute();
    expectReturnCardsRemoved();
    const labels = cardLabels().join("|");
    for (const kept of ["Holding days", "Range", "Calculated position APR", "Fees accrued", "Current position value"]) expect(labels).toContain(kept);
    // 5 top-level cards: the emphasised APR card spans both columns so the 2-col grid has no hole.
    const grid = container.querySelector('[aria-label="Performance results"] .grid.sm\\:grid-cols-2')!;
    expect(grid.children).toHaveLength(5);
    expect(grid.querySelectorAll(":scope > .sm\\:col-span-2")).toHaveLength(1);
  });

  it("hides the USD return / PnL / deposited cards when no token-equivalent view exists", async () => {
    (response.tokenNative as unknown) = null;
    await scan();
    await compute();
    expectReturnCardsRemoved();
    const labels = cardLabels().join("|");
    for (const kept of ["Holding days", "Range", "Calculated position APR (USD)", "Current equity (USD)", "Fees accrued (USD)"]) expect(labels).toContain(kept);
    const grid = container.querySelector('[aria-label="Performance results"] .grid.sm\\:grid-cols-2')!;
    expect(grid.children).toHaveLength(5);
  });

  it("labels the APR tile 'Calculated position APR' with a compliant time-weighted description", async () => {
    await scan();
    await compute();
    const results = container.querySelector('[aria-label="Performance results"]')!;
    const text = results.textContent ?? "";
    expect(cardLabels()).toContain("Calculated position APR");
    expect(text).toContain("Trading fees accrued so far, annualized by time-weighted capital. Not a forecast or a promised return.");
    expect(text).not.toMatch(/not a prediction|Est\. (trading-fee|fee-only)/i);
    // banned marketing words (copy guard): none in the tile copy or its labels
    expect(`${text} ${cardLabels().join(" ")}`).not.toMatch(/\b(APY|earn(s|ed|ing)?|yield|backtest|guaranteed|open source)\b/i);
  });

  it("keeps one APR and leaves the exit estimate to the Withdraw tool", async () => {
    Object.assign(response.metrics, { feesEarnedUsd: 0.125 });
    await scan();
    await compute();
    const results = container.querySelector('[aria-label="Performance results"]')!;
    expect(cardLabels().filter((label) => label.includes("APR"))).toEqual(["Calculated position APR"]);
    expect(results.textContent).toContain("$0.1250 USD");
    expect(results.textContent).toContain("In range");
    expect(results.querySelector('[aria-label="Exit estimates"]')).toBeNull();
    expect(results.textContent).not.toContain("Preview exit: USDC + SOL");
    expect(results.textContent).not.toMatch(/Read ledger, history and HODL|Verified, read-only|Details: position ledger|USD \(secondary|Details: data sources/);
  });

  it("labels the APR as an estimate and shows how the position value splits into liquidity and unclaimed fees", async () => {
    await scan();
    await compute();
    const results = container.querySelector('[aria-label="Performance results"]')!;
    expect(results.textContent).toContain("Not a forecast or a promised return");
    // The long APR explanation is one footnote now.
    expect(results.textContent).toContain("Estimate, not a promised return.");
    expect(results.textContent).not.toContain("Additional deposits are not time-weighted");
    const te = response.tokenNative!.tokenEquivalent!;
    expect(results.textContent).toContain(`Liquidity ${te.metrics.liquidity.toPrecision(6)} + unclaimed fees ${te.metrics.uncollectedFees.toPrecision(6)} ${te.baseSymbol}`);
    expect(te.metrics.liquidity + te.metrics.uncollectedFees).toBeCloseTo(te.metrics.equity, 6);
  });

  it("labels the USD view the same way: equity = liquidity + unclaimed fees", async () => {
    (response.tokenNative as unknown) = null;
    Object.assign(response.metrics, { currentEquityUsd: 1080, liquidityUsd: 1020, uncollectedFeesUsd: 60, feesEarnedUsd: 80 });
    await scan();
    await compute();
    const text = container.querySelector('[aria-label="Performance results"]')!.textContent!;
    expect(text).toContain("Liquidity $1020.0000 + unclaimed fees $60.0000");
    expect(text).toContain("Collected plus unclaimed fees");
  });

  it("uses the shared position in embedded mode without rescanning the wallet", async () => {
    await act(async () => { render(walletA, "", firstMint); });
    await until(() => fetchMock.mock.calls.length >= 1 && Boolean(container.querySelector('[aria-label="Performance results"] .grid')));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.some(([url]) => url.startsWith("/api/wallet?"))).toBe(false);
    expect(container.querySelector("#perf-position")).toBeNull();
    expect(container.textContent).not.toContain("Look up another position by NFT mint");
    expect(container.textContent).not.toContain("Compute performance");
    expect(fetchMock.mock.calls[0]?.[0]).toContain(`positionMint=${firstMint}`);
    expect(container.querySelector('[aria-label="Performance results"]')).not.toBeNull();
    // No exit estimate here (it moved to Withdraw): no exit-preview read either.
    expect(container.textContent).not.toContain("Preview exit: USDC + SOL");
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith("/api/lp-decision/exit-preview"))).toBe(false);
    response = { ...response, positionMint: secondMint };
    await act(async () => { render(walletA, "", secondMint); });
    expect(container.querySelector("#perf-heading")).toBeNull();
    expect(container.textContent).not.toContain("Position assets");
    await until(() => String(fetchMock.mock.calls.at(-1)?.[0]).includes(`positionMint=${secondMint}`));
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain(`positionMint=${secondMint}`);
    expect(container.querySelector('[aria-label="Performance results"]')).not.toBeNull();
  });

  it("allows retry after an automatic performance lookup fails", async () => {
    fetchMock.mockRejectedValueOnce(new Error("RPC unavailable"));
    await act(async () => { render(walletA, "", firstMint); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("RPC unavailable");
    const retry = Array.from(container.querySelectorAll("button")).find((item) => item.textContent === "Retry performance");
    expect(retry).toBeDefined();
    await act(async () => { retry!.click(); });
    expect(container.querySelector('[aria-label="Performance results"]')).not.toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ignores the previous position response when selection changes during loading", async () => {
    let resolveFirst!: (value: { ok: boolean; json: () => Promise<typeof fixture> }) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    await act(async () => { render(walletA, "", firstMint); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(container.textContent).toContain("Loading performance…");
    const firstSignal = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].signal!;

    response = { ...response, positionMint: secondMint };
    await act(async () => { render(walletA, "", secondMint); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(firstSignal.aborted).toBe(true);
    const currentResults = container.querySelector('[aria-label="Performance results"] .grid')?.textContent;
    expect(currentResults).toBeTruthy();
    await act(async () => { resolveFirst({ ok: true, json: async () => ({ ...fixture, rangeSide: "stale position range" }) }); });
    expect(container.querySelector('[aria-label="Performance results"] .grid')?.textContent).toBe(currentResults);
    expect(container.textContent).not.toContain("stale position range");
  });

});

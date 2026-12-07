// @vitest-environment happy-dom
// Request budget for opening /app on the Yield Compound tab. Every position read here costs several Solana RPC calls on the
// server (selected-state 4, compound-state about 9, compound-confirm about 2 plus a compound read), and the RPC provider
// rate-limits per second, so duplicate reads on load are what turned into "Solana RPC is temporarily unavailable".
import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SelectedApp } from "./selected-app";
import { persistCompoundAttempt } from "@sofinance/engine/compound-attempt";
import { compoundHistoryFixture } from "@/lib/test-support/compound-history-fixture";
import { testKeypair } from "@/lib/test-support/send-fixtures";
import { USDC_MINT } from "@sofinance/engine/ids";

vi.mock("next/navigation", () => ({ usePathname: () => "/app" }));
vi.mock("./use-sol-usdc-price", () => ({ useSolUsdcPrices: () => ({ rate: null, usdcUsd: null }) }));
vi.mock("./use-token-metadata", () => ({ useTokenMetadata: () => ({}) }));
vi.mock("./transaction-status-dialog", () => ({ TransactionStatusDialog: () => null }));
// The real Compound controller; the test keeps its latest `onConfirmed` to play a confirmed compound.
const compoundProbe = vi.hoisted(() => ({ onConfirmed: undefined as (() => void) | undefined }));
vi.mock("./use-compound-controller", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./use-compound-controller")>();
  return { ...actual, useCompoundController: (args: Parameters<typeof actual.useCompoundController>[0]) => {
    compoundProbe.onConfirmed = args.onConfirmed; return actual.useCompoundController(args);
  } };
});
vi.mock("./wallet-connection", async (importOriginal) => ({ ...await importOriginal<typeof import("./wallet-connection")>(),
  useWalletConnection: () => ({ address: wallet, connected: true, connect: vi.fn(), disconnect: vi.fn(), isMobile: false, walletsCount: 1,
    connectionError: "", signTransaction: vi.fn() }) }));

let wallet: string;
let container: HTMLDivElement, root: Root;
let fixture: ReturnType<typeof compoundHistoryFixture>;
let paths: string[];
let reportMints: string[];
const latencyMs = 300;
const otherMint = testKeypair(81).publicKey.toBase58();
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const count = (path: string) => paths.filter((item) => item === path).length;

function position(positionMint: string) {
  return { positionMint, positionAccount: "p", poolId: fixture.state.poolId, mintA: fixture.state.mintA, mintB: fixture.state.mintB,
    symbolA: "A", symbolB: "B", decimalsA: 8, decimalsB: 6, feeTierBps: 1, tickLower: -10, tickUpper: 10, tickCurrent: 0, rangeSide: "inside", liquidity: "1" };
}

function selectedState(positionMint: string) {
  return { ...fixture.state, wallet, slot: 1, fetchedAt: Date.now(), positionMint, inputKind: "token", inputMint: USDC_MINT, inputDecimals: 6,
    inputTokenProgram: null, inputAccount: "a", inputBalance: "1000000", wsolBalance: "0", ataAExists: true, ataBExists: true, tickSpacing: 1,
    programA: "x", programB: "x", nftProgram: "x", ataA: "a", ataB: "b", balances: { a: "0", b: "0", input: "1000000" }, sqrtPriceX64: "1", tickCurrent: 0,
    tickLower: -10, tickUpper: 10, lowerSqrtX64: "1", upperSqrtX64: "2", price: "1", inRange: true, liquidity: "1", poolLiquidity: "1",
    currentAmounts: { a: "0", b: "0" }, ownsNft: true, paused: false, transferFee: false, frozen: false, unsupportedExtensions: [],
    solLamports: 1_000_000_000, sufficientSol: true };
}

function compoundState(positionMint: string) {
  return { ...selectedState(positionMint), ...fixture.state, wallet, positionMint, currentAmounts: { a: "0", b: "0" } };
}

function serve(confirmation: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://x");
    paths.push(url.pathname);
    if (url.pathname === "/api/portfolio") {
      const request = JSON.parse(String(init?.body)) as { wallet: string; positions: { key: string }[] };
      reportMints.push(...request.positions.map((item) => item.key.split(":")[1]!));
      await new Promise((resolve) => setTimeout(resolve, latencyMs));
      return Response.json({ wallet: request.wallet, positions: request.positions.map(({ key }) => ({ key, status: "ready",
        figures: { stock: "TSLA", shares: 1, valueUsd: 100, unclaimedFeesUsd: 1, cumulativeFeesUsd: 2 },
        evaluatedAt: new Date().toISOString(), historyComplete: true, historyRefreshResolved: true })) });
    }
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as { positionMint?: string } : {};
    const positionMint = url.searchParams.get("positionMint") || body.positionMint || fixture.state.positionMint;
    if (url.pathname === "/api/wallet") return Response.json({ wallet, slot: 1, fetchedAt: 1, positions: [position(otherMint), position(fixture.state.positionMint)],
      assets: [{ kind: "token", mint: USDC_MINT, tokenProgram: null, decimals: 6, balance: "1", totalBalance: "1", account: "a", eligible: true, reason: null }] });
    if (url.pathname === "/api/selected-state") return Response.json(selectedState(positionMint));
    if (url.pathname === "/api/compound-state") return Response.json(compoundState(positionMint));
    if (url.pathname === "/api/dex/meteora-dlmm/positions" || url.pathname === "/api/dex/orca-whirlpool/positions" || url.pathname === "/api/dex/byreal-clmm/positions") return Response.json({ positions: [] });
    if (url.pathname === "/api/compound-confirm") return Response.json({ signature: fixture.attempt.signature, ...confirmation });
    return Response.json({});
  }));
}

async function open(initialMint = "") {
  await act(async () => root.render(createElement(SelectedApp as FunctionComponent<{ initialView: "compound"; initialMint: string }>,
    { initialView: "compound", initialMint })));
  for (let step = 0; step < 40; step++) await advance(100);
}

beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); window.localStorage.clear();
  fixture = compoundHistoryFixture(); wallet = fixture.wallet; paths = []; reportMints = [];
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("opening the Compound fees tab reads each position source once", () => {
  it("without a saved compound: one wallet scan, one selected read, one compound read and one positions read per registry DEX", async () => {
    serve({ status: "pending", chainStatus: "pending", state: null });
    await open(fixture.state.positionMint);
    // Each registry DEX (Meteora, Orca, Byreal) is read exactly once per wallet; the Raydium reads are unchanged.
    // The two Raydium rows share one compact Portfolio request.
    expect([...paths].sort()).toEqual(["/api/closed-positions", "/api/compound-state", "/api/dex/byreal-clmm/positions", "/api/dex/meteora-dlmm/positions", "/api/dex/orca-whirlpool/positions", "/api/portfolio", "/api/selected-state", "/api/wallet"]);
    expect(paths.filter((path) => !path.startsWith("/api/dex/") && path !== "/api/portfolio" && path !== "/api/closed-positions")).toEqual(["/api/wallet", "/api/selected-state", "/api/compound-state"]);
    expect(new Set(reportMints)).toEqual(new Set([otherMint, fixture.state.positionMint]));
  });

  it("Refresh reads every position's Portfolio numbers again; a confirmed compound reads that position's again", async () => {
    serve({ status: "pending", chainStatus: "pending", state: null });
    await open(fixture.state.positionMint);
    expect(new Set(reportMints)).toEqual(new Set([otherMint, fixture.state.positionMint]));
    const loaded = reportMints.length;
    expect(loaded).toBe(2);
    // Nothing reads again on its own inside the cache minute…
    for (let step = 0; step < 20; step++) await advance(100);
    expect(reportMints).toHaveLength(loaded);
    // …but Refresh forgets the cached reports and reads both positions again.
    const refresh = [...container.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Refresh")!;
    await act(async () => refresh.click());
    for (let step = 0; step < 20; step++) await advance(100);
    expect(reportMints.slice(loaded).sort()).toEqual([otherMint, fixture.state.positionMint].sort());
    // A confirmed compound re-reads the aggregate, so totals and every row stay on the same response.
    const refreshed = reportMints.length;
    await act(async () => compoundProbe.onConfirmed?.());
    for (let step = 0; step < 20; step++) await advance(100);
    expect(reportMints.slice(refreshed).sort()).toEqual([otherMint, fixture.state.positionMint].sort());
    expect(count("/api/portfolio")).toBe(3);
  });

  it("a saved compound that already finalized is checked once, and its fresh position read replaces a second compound read", async () => {
    persistCompoundAttempt(window.localStorage, fixture.attempt);
    serve({ status: "success", chainStatus: "success", state: compoundState(fixture.state.positionMint) });
    await open(fixture.state.positionMint);
    expect(count("/api/compound-confirm")).toBe(1);
    expect(count("/api/compound-state")).toBe(1);
    expect(count("/api/wallet")).toBe(1);
    // The finalized compound changed balances, so the selected reader refreshes once (it has no copy in the confirmation).
    expect(count("/api/selected-state")).toBe(2);
    expect(container.textContent).not.toContain("Reading harvested fees failed");
  });

  it("a finalized confirmation without a position read still refreshes the compound read", async () => {
    persistCompoundAttempt(window.localStorage, fixture.attempt);
    serve({ status: "manual-review", chainStatus: "success", state: null });
    await open(fixture.state.positionMint);
    expect(count("/api/compound-confirm")).toBe(1);
    expect(count("/api/compound-state")).toBe(2);
  });

  it("a confirmation read for another position does not replace the selected position's read", async () => {
    persistCompoundAttempt(window.localStorage, fixture.attempt);
    serve({ status: "success", chainStatus: "success", state: compoundState(otherMint) });
    await open(fixture.state.positionMint);
    expect(count("/api/compound-confirm")).toBe(1);
    expect(count("/api/compound-state")).toBe(2);
  });
});

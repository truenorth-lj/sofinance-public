// @vitest-environment happy-dom
import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SelectedApp } from "../selected-app";
import { testKeypair } from "@/lib/test-support/send-fixtures";

const WALLET = testKeypair(91).publicKey.toBase58();
const POOL = "8k2c9Kiavx5pbWc2dmzhL7vFp11sLgMcKFfSueq8haAh";
const MINT_A = "TSLAqBbv4CNCnzWFeB7LmydAyEiNMJtve7DYKLpdK4S";
const MINT_B = "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB";
const ids = { raydium: testKeypair(92).publicKey.toBase58(), meteora: testKeypair(94).publicKey.toBase58(), orca: testKeypair(95).publicKey.toBase58(), byreal: testKeypair(96).publicKey.toBase58() };
const HOLDINGS = { liquidityRaw: { a: "1250000", b: "98700000" }, unclaimedFeesRaw: { a: "1500", b: "230000" } };
const reg = (source: string, id: string) => ({ key: `${source}:${id}`, source, chain: "solana", nativeId: id, poolId: POOL,
  tokenA: { id: MINT_A, symbol: "SPCX", decimals: 6 }, tokenB: { id: MINT_B, symbol: "SPCXx", decimals: 8 },
  range: { mode: "price", lower: 0.98, upper: 1.02, current: 1 }, rangeStatus: "in", liquidity: "5000", valueUsd: null, holdings: HOLDINGS, native: {} });
const raydiumRow = { positionMint: ids.raydium, positionAccount: "p", poolId: POOL, mintA: MINT_A, mintB: MINT_B, symbolA: "SPCX", symbolB: "SPCXx",
  decimalsA: 8, decimalsB: 6, feeTierBps: 1, tickLower: -10, tickUpper: 10, tickCurrent: 0, rangeSide: "inside", liquidity: "1" };

vi.mock("next/navigation", () => ({ usePathname: () => "/app" }));
vi.mock("../use-sol-usdc-price", () => ({ useSolUsdcPrices: () => ({ rate: null, usdcUsd: null }) }));
vi.mock("../use-token-metadata", () => ({ useTokenMetadata: () => ({}) }));
vi.mock("../transaction-status-dialog", () => ({ TransactionStatusDialog: () => null }));
vi.mock("../wallet-connection", async (importOriginal) => ({ ...await importOriginal<typeof import("../wallet-connection")>(),
  useWalletConnection: () => ({ address: WALLET, connected: true, connect: vi.fn(), disconnect: vi.fn(), isMobile: false, walletsCount: 1,
    connectionError: "", signTransaction: vi.fn() }) }));

let container: HTMLDivElement; let root: Root;
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://x");
    if (url.pathname === "/api/wallet") return Response.json({ wallet: WALLET, slot: 1, fetchedAt: 1, positions: [raydiumRow], assets: [] });
    if (url.pathname === "/api/portfolio") {
      const request = JSON.parse(String(init?.body)) as { positions: { key: string }[] };
      return Response.json({ wallet: WALLET, positions: request.positions.map(({ key }) => ({ key, status: "ready",
        figures: { stock: "SPCX", shares: null, valueUsd: 502, unclaimedFeesUsd: 0.75, cumulativeFeesUsd: 2 },
        evaluatedAt: "2026-11-15T00:00:00Z", historyComplete: true, historyRefreshResolved: true })) });
    }
    const m = url.pathname.match(/^\/api\/dex\/([^/]+)\/positions$/);
    if (m) return Response.json({ positions: m[1] === "meteora-dlmm" ? [reg("meteora-dlmm", ids.meteora)] : m[1] === "orca-whirlpool" ? [reg("orca-whirlpool", ids.orca)] : m[1] === "byreal-clmm" ? [reg("byreal-clmm", ids.byreal)] : [] });
    return Response.json({}, { status: 404 });
  }));
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("compound all checklist titles", () => {
  it("shows the pair for every venue", async () => {
    await act(async () => root.render(createElement(SelectedApp as FunctionComponent<Record<string, unknown>>, {})));
    await settle();
    const button = [...container.querySelectorAll<HTMLButtonElement>("[data-testid=compound-all]")].find((b) => !b.hasAttribute("aria-disabled"))!;
    await act(async () => button.click()); await settle();
    const rows = [...container.querySelectorAll("[data-testid=compound-all-row]")].map((row) => ({ key: (row as HTMLElement).dataset.key, title: row.querySelector("p")!.textContent, sub: row.querySelectorAll("p")[1]?.textContent }));
    expect(rows.map((row) => row.key!.split(":")[0]).sort()).toEqual(["byreal-clmm", "meteora-dlmm", "orca-whirlpool", "raydium-clmm"]);
    expect(rows.map((row) => row.title)).toEqual(["SPCX / SPCXx", "SPCX / SPCXx", "SPCX / SPCXx", "SPCX / SPCXx"]);
  });
});

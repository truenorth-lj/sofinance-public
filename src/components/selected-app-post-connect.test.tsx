// @vitest-environment happy-dom
// Portfolio deep links from the connected-wallet banner: ?compoundAll=1 and ?position=&add=1 open the
// existing dialogs after positions load, and never while the scan is still in flight. Nothing is signed.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SelectedApp } from "./selected-app";
import { WalletConnectionContext, type WalletConnection } from "./wallet-connection";
import { testKeypair } from "@/lib/test-support/send-fixtures";
import { USDC_MINT } from "@sofinance/engine/ids";
import { openPopup } from "./test-support/portfolio-popups";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/portfolio" }));

const wallet = testKeypair(181).publicKey.toBase58();
const FIRST = testKeypair(182).publicKey.toBase58();
const mintB = testKeypair(183).publicKey.toBase58();
const state = (positionMint: string) => ({
  wallet, positionMint, inputMint: USDC_MINT, inputKind: "token", inputDecimals: 6,
  inputBalance: "1000000", ownsNft: true, sufficientSol: true, unsupportedExtensions: [],
  mintA: USDC_MINT, mintB, decimalsA: 6, decimalsB: 9, currentAmounts: { a: "1000000", b: "1000000000" },
  balances: { a: "1000000", b: "1000000000" }, solLamports: 1000000000, price: "1", tickLower: 0, tickUpper: 10,
  slot: 1, liquidity: "1000000", rangeSide: "inside", inRange: true, poolId: testKeypair(184).publicKey.toBase58(),
  fees: { a: "1000", b: "0" }, rewards: [], eligible: true,
});

let root: Root, container: HTMLDivElement, connection: WalletConnection;
let holdWallet: Promise<void> | null;
let releaseWallet: (() => void) | null;
const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await vi.advanceTimersByTimeAsync(30); }); };

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  holdWallet = null;
  releaseWallet = null;
  window.history.replaceState(null, "", "/app/portfolio");
  connection = {
    address: wallet, connected: true, connect: vi.fn(), disconnect: vi.fn(), isMobile: false,
    walletsCount: 1, connectionError: "", signTransaction: vi.fn(),
  };
  vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
  vi.spyOn(HTMLDialogElement.prototype, "close").mockImplementation(function (this: HTMLDialogElement) { this.removeAttribute("open"); });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path.startsWith("/api/wallet?")) {
      if (holdWallet) await holdWallet;
      return Response.json({
        wallet,
        positions: [{ ...state(FIRST), nftAccount: wallet }],
        assets: [{ kind: "token", mint: USDC_MINT, balance: "1000000", totalBalance: "1000000", decimals: 6, eligible: true, symbol: "USDC" }],
      });
    }
    if (path.startsWith("/api/selected-state?")) return Response.json(state(new URL(path, "http://x").searchParams.get("positionMint") ?? FIRST));
    if (path === "/api/compound-state") return Response.json(state(FIRST));
    if (path === "/api/portfolio") {
      const request = JSON.parse(String(init?.body)) as { positions: { key: string }[] };
      return Response.json({
        wallet,
        positions: request.positions.map(({ key }) => ({
          key, status: "ready",
          figures: { stock: null, shares: null, valueUsd: 1, unclaimedFeesUsd: 0.75, cumulativeFeesUsd: 1 },
          unclaimedFeesRaw: { a: "1000", b: "0" },
          evaluatedAt: "2026-12-25T00:00:00Z", historyComplete: true, historyRefreshResolved: true,
        })),
      });
    }
    if (path === "/api/token-metadata") return Response.json({ tokens: {} });
    if (path === "/api/sol-usdc-price") return Response.json({ rate: 100, usdcUsd: 1 });
    if (path.includes("/positions")) return Response.json({ positions: [] });
    return Response.json({ error: "not in this test" }, { status: 503 });
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  releaseWallet?.();
  await act(async () => root.unmount());
  expect(connection.signTransaction).not.toHaveBeenCalled();
  container.remove();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount(props: { initialCompoundAll?: boolean; initialAdd?: boolean; initialPositionKey?: string }) {
  await act(async () => {
    root.render(
      <WalletConnectionContext.Provider value={connection}>
        <SelectedApp {...props} />
      </WalletConnectionContext.Provider>,
    );
  });
}

it("does not open Compound all or Add liquidity while positions are still loading", async () => {
  holdWallet = new Promise((resolve) => { releaseWallet = resolve; });
  await mount({ initialCompoundAll: true, initialAdd: true, initialPositionKey: `raydium-clmm:${FIRST}` });
  await settle();
  expect(openPopup(container, "compound-all-popup")).toBeNull();
  expect(openPopup(container, "deposit-popup")).toBeNull();
});

it("opens the existing Compound all dialog for ?compoundAll=1 after positions load", async () => {
  await mount({ initialCompoundAll: true });
  await settle();
  expect(openPopup(container, "compound-all-popup")).not.toBeNull();
  expect(container.querySelector('[data-testid="compound-all-start"]')).not.toBeNull();
});

it("opens the existing Add liquidity popup for ?position=&add=1 after positions load", async () => {
  await mount({ initialAdd: true, initialPositionKey: `raydium-clmm:${FIRST}` });
  await settle();
  expect(openPopup(container, "deposit-popup")).not.toBeNull();
});

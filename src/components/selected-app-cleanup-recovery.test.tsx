// @vitest-environment happy-dom
// Real SelectedApp, Add controller and Compound controller; stop at the offline prepare boundary.
import { act, createElement, useLayoutEffect, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SelectedApp } from "./selected-app";
import { openRowTool } from "./test-support/portfolio-popups";
import { RecoveryPage } from "./portfolio/recovery-page";
import { WalletConnectionContext, type WalletConnection } from "./wallet-connection";
import type { CompoundController } from "./use-compound-controller";
import { compoundHistoryFixture } from "@sofinance/engine/test-support/compound-history-fixture";
import { loadCompoundReceipts, persistCompoundReceipt } from "@sofinance/engine/compound-attempt";
import { USDC_MINT } from "@sofinance/engine/ids";

vi.mock("next/navigation", () => ({ usePathname: () => "/app" }));
vi.mock("./use-sol-usdc-price", () => ({ useSolUsdcPrices: () => ({ rate: null, usdcUsd: null }) }));
vi.mock("./use-token-metadata", () => ({ useTokenMetadata: () => ({}) }));
const probe = vi.hoisted(() => ({ current: null as CompoundController | null,
  commits: [] as { mint: string | undefined; canCompound: boolean; canCleanup: boolean }[] }));
vi.mock("./use-compound-controller", async (load) => {
  const original = await load<typeof import("./use-compound-controller")>();
  return { useCompoundController: (args: Parameters<typeof original.useCompoundController>[0]) => {
    const result = original.useCompoundController(args);
    useLayoutEffect(() => {
      probe.current = result;
      probe.commits.push({ mint: result.positionMint, canCompound: result.canCompound, canCleanup: result.canCleanup });
      // Exercise the command guard too, not only the disabled primary button.
      if (!result.positionMint) result.compound();
    });
    return result;
  } };
});

const fixture = compoundHistoryFixture();
const otherMint = compoundHistoryFixture().state.mintA;
const position = (positionMint: string) => ({ ...fixture.state, positionMint, symbolA: "AAA", symbolB: "BBB",
  liquidity: "1", feeTierBps: 1, tickLower: -10, tickUpper: 10, tickCurrent: 0, rangeSide: "inside" });
let container: HTMLDivElement;
let root: Root;
let calls: { url: string; body: Record<string, unknown> | null }[];
let positions: string[];
let eligible: boolean;
const sign = vi.fn(async () => { throw new Error("Signing is forbidden in this regression test"); });
const send = vi.fn(async () => { throw new Error("Sending is forbidden in this regression test"); });
const settle = async () => { for (let i = 0; i < 20; i++) await act(async () => { await vi.advanceTimersByTimeAsync(100); }); };
const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.startsWith(label))!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  calls = []; positions = []; eligible = false; probe.current = null; probe.commits = [];
  sign.mockClear(); send.mockClear();
  persistCompoundReceipt(localStorage, { wallet: fixture.wallet, positionMint: fixture.state.positionMint,
    sourceSignature: fixture.attempt.signature, compoundAccounts: fixture.attempt.summary.compoundAccounts });
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.startsWith("/api/wallet?")) return Response.json({ wallet: fixture.wallet, slot: 1, fetchedAt: 1,
      positions: positions.map(position), assets: eligible ? [{ kind: "token", mint: USDC_MINT, decimals: 6,
        balance: "1000000", totalBalance: "1000000", account: fixture.state.nftAta, tokenProgram: null, eligible: true, reason: null }] : [] });
    if (url === "/api/compound-state") return Response.json({ ...fixture.state, positionMint: JSON.parse(String(init?.body)).positionMint });
    if (url === "/api/portfolio") {
      const request = JSON.parse(String(init?.body)) as { wallet: string; positions: { key: string }[] };
      return Response.json({ wallet: request.wallet, positions: request.positions.map(({ key }) => ({ key, status: "ready",
        figures: { stock: null, shares: null, valueUsd: 1, unclaimedFeesUsd: 0, cumulativeFeesUsd: 0 },
        evaluatedAt: "2026-12-25T00:00:00Z", historyComplete: true, historyRefreshResolved: true })) });
    }
    // A deliberate prepare rejection proves reachability, without constructing/signing/sending any transaction.
    if (url.endsWith("-prepare")) return Response.json({ error: "Offline prepare boundary reached" }, { status: 400 });
    return Response.json({});
  }));
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); localStorage.clear();
  vi.useRealTimers(); vi.unstubAllGlobals();
});
const connection = (): WalletConnection => ({ address: fixture.wallet, connected: true, connect: vi.fn(), disconnect: vi.fn(),
  isMobile: false, walletsCount: 1, connectionError: "", signTransaction: sign, signAndSendTransaction: send });
async function mount() {
  await act(async () => root.render(createElement(WalletConnectionContext.Provider, { value: connection() },
    createElement(SelectedApp as FunctionComponent<{ initialView: "compound" }>, { initialView: "compound" }))));
  await settle();
}
async function mountRecovery() {
  await act(async () => root.render(createElement(WalletConnectionContext.Provider, { value: connection() },
    createElement(RecoveryPage, {}))));
  await settle();
}
const harvestOnScreen = () => !!container.querySelector('[data-testid="harvest-accounts-standalone"]')
  || [...container.querySelectorAll("summary, button")].some((node) => /Harvest account management|Clean up all balances|Retrieve this balance/.test(node.textContent ?? ""));

describe("All positions wallet-wide leftover recovery", () => {
  it.each([
    ["zero LP", false, "Clean up all balances", "/api/compound-cleanup-prepare"],
    ["zero LP", false, "Retrieve this balance", "/api/compound-recover-prepare"],
    ["LP without eligible input", true, "Clean up all balances", "/api/compound-cleanup-prepare"],
    ["LP without eligible input", true, "Retrieve this balance", "/api/compound-recover-prepare"],
  ] as const)("%s: %s %s reaches only wallet recovery prepare", async (_case, hasPosition, label, endpoint) => {
    // The saved receipt belongs to an NFT no longer held, even when a different LP remains.
    positions = hasPosition ? [otherMint] : [];
    eligible = !hasPosition; // Zero LP still has spendable USDC; the other case isolates missing input.
    await mount();
    expect(probe.current?.positionMint).toBeUndefined();
    expect(probe.current?.receipts).toHaveLength(1);
    expect(probe.current?.canCompound).toBe(false);
    expect(probe.current?.canCleanup).toBe(true);
    expect(probe.current?.ready).toBe(true);
    // Harvest account management is off the Portfolio main screen (LJ 11/14); a Raydium position's Activity popup links to it.
    expect(harvestOnScreen()).toBe(false);
    expect(container.querySelector('[data-testid="harvest-recovery-link"]')).toBeNull();
    if (hasPosition) {
      // The row's Compound is the only Compound entry (LJ 11/14); nothing runs until it is clicked.
      expect(container.querySelector('[data-testid="position-row-action"][data-tool="compound"]')).not.toBeNull();
      expect(container.textContent).not.toContain("One-click compound");
      await openRowTool(container, "activity", `raydium-clmm:${otherMint}`); await settle();
      expect(container.querySelector<HTMLAnchorElement>('[data-testid="harvest-recovery-link"]')?.getAttribute("href"))
        .toBe(`/app/portfolio/recovery?position=${encodeURIComponent(`raydium-clmm:${otherMint}`)}`);
    } else expect(container.querySelector('[data-testid="harvest-recovery-link"]')).toBeNull();
    expect(calls.filter(c => c.url.endsWith("-prepare"))).toEqual([]);
    // The same wallet-wide recovery runs on /app/portfolio/recovery.
    await act(async () => root.unmount()); root = createRoot(container); calls = [];
    await mountRecovery();
    expect(probe.current?.positionMint).toBeUndefined();
    expect(probe.current?.receipts).toHaveLength(1);
    expect(probe.current?.canCleanup).toBe(true);
    expect(container.querySelector('[data-testid="harvest-recovery-page"]')).not.toBeNull();
    expect(button("Clean up all balances").disabled).toBe(false);
    expect(button("Retrieve this balance").disabled).toBe(false);
    await act(async () => button(label).click()); await settle();
    expect(calls.filter(c => c.url.endsWith("-prepare"))).toEqual([{ url: endpoint,
      body: { wallet: fixture.wallet, compoundAccounts: fixture.attempt.summary.compoundAccounts } }]);
    expect(loadCompoundReceipts(localStorage, fixture.wallet).receipts).toHaveLength(1);
    expect(sign).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });

  it("Compound all on the Portfolio screen is greyed out and sends nothing (both the desktop and the phone button)", async () => {
    positions = [fixture.state.positionMint, otherMint]; eligible = true;
    await mount();
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('[data-testid="compound-all"]')];
    expect(buttons).toHaveLength(2);
    const before = calls.length;
    for (const target of buttons) { await act(async () => target.click()); await settle(); }
    expect(buttons.every((target) => target.getAttribute("aria-disabled") === "true")).toBe(true);
    expect(calls.slice(before)).toEqual([]);
    expect(calls.filter((c) => c.url.endsWith("-prepare"))).toEqual([]);
    expect(sign).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });

  it("keeps position compound fenced during read-only B to eligible-input reconciliation", async () => {
    positions = [fixture.state.positionMint, otherMint];
    await mount();
    // Opening B's Add popup selects B.
    await openRowTool(container, "deposit", `raydium-clmm:${otherMint}`); await settle();
    const before = probe.commits.length;
    eligible = true;
    // The page's one Refresh rescans the wallet; the Compound controller stays mounted across popups.
    await act(async () => button("Refresh").click()); await settle();
    const transition = probe.commits.slice(before);
    expect(transition.some(c => c.mint === undefined)).toBe(true);
    expect(transition.filter(c => !c.mint).every(c => !c.canCompound && c.canCleanup)).toBe(true);
    expect(transition.filter(c => c.mint).every(c => c.mint === otherMint)).toBe(true);
    expect(probe.current?.positionMint).toBe(otherMint);
    expect(probe.current?.canCompound).toBe(true);
    expect(calls.filter(c => c.url.endsWith("-prepare"))).toEqual([]);
    expect(sign).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
  });
});

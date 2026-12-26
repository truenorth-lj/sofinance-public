// @vitest-environment happy-dom
// /pools (pools page): the unified pool list, and the Robinhood Chain open dialog (MetaMask) over it.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({ openRhc: null as null | ((r: { pool: unknown }) => void), deepLink: [] as (string | undefined)[], deepLinkCalc: [] as (string | undefined)[], initialQuery: [] as (string | undefined)[], snapshotApr: [] as unknown[],
  panel: vi.fn<(props: Record<string, unknown>) => void>() }));
vi.mock("../ink", () => ({
  InkShell: ({ children }: { children: unknown }) => createElement("main", null, children as never),
}));
vi.mock("../site-header", () => ({ SiteHeader: () => null }));
vi.mock("../site-footer", () => ({ SiteFooter: () => null }));
vi.mock("../wallet-connection", () => ({ useWalletConnection: () => ({ address: null, connected: false, connect: vi.fn(), disconnect: vi.fn() }) }));
vi.mock("./unified-pools-panel", () => ({
  UnifiedPoolsPanel: (props: { onOpenRhc: (r: { pool: unknown }) => void; deepLinkPool?: string; deepLinkCalc?: string; initialQuery?: string; snapshotApr?: unknown }) => {
    seen.snapshotApr.push(props.snapshotApr);
    seen.openRhc = props.onOpenRhc; seen.deepLink.push(props.deepLinkPool); seen.deepLinkCalc.push(props.deepLinkCalc); seen.initialQuery.push(props.initialQuery); return createElement("section", { id: "pools" });
  },
}));
vi.mock("../rhc-univ4-open-panel", () => ({ RhcUniv4OpenPanel: (props: Record<string, unknown>) => {
  seen.panel(props);
  return createElement("div", { "data-testid": "rhc-open-panel" });
} }));

import { PoolsPage, POOLS_PAGE_SUBLINE, POOLS_PAGE_TITLE } from "./pools-page";
import { POOLS_COPY } from "@/lib/pools-copy";
import { EvmWalletProvider } from "../evm-wallet-connection";
import { createEvmSession } from "@/lib/rhc-wallet/evm-session";

const USER = "0xb95b77e9429643cbafde865fa2a9f687e8d21b04";
const evmProvider = { request: async ({ method }: { method: string }) => (method === "eth_chainId" ? "0x1237" : method.startsWith("eth_") ? [USER] : null) };
const discover = async () => [{ info: { uuid: "mm", name: "MetaMask", rdns: "io.metamask" }, provider: evmProvider }];

let container: HTMLDivElement; let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  seen.openRhc = null; seen.deepLink = []; seen.deepLinkCalc = []; seen.initialQuery = []; seen.snapshotApr = []; seen.panel.mockReset();
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe("PoolsPage (/pools)", () => {
  it("has exactly one h1, titled Pools, and no InkHero card", async () => {
    await act(async () => { root.render(createElement(EvmWalletProvider, { enabled: false, session: createEvmSession({ discover }) },
      createElement(PoolsPage, { flags: { orca: false, meteora: false, rhc: true }, rhcSigningEnabled: true }))); });
    const headings = [...container.querySelectorAll("h1")];
    expect(headings).toHaveLength(1);
    expect(headings[0]!.textContent).toBe(POOLS_PAGE_TITLE);
    expect(POOLS_PAGE_TITLE).toBe("Pools");
    expect(container.textContent).toContain(POOLS_PAGE_SUBLINE);
    expect(POOLS_PAGE_SUBLINE).toBe("Liquidity pools on Solana, Robinhood Chain and Base");
    expect([POOLS_COPY.en.h1, POOLS_COPY.en.heading]).toEqual([POOLS_PAGE_TITLE, POOLS_PAGE_SUBLINE]);
    expect(container.textContent).toContain("Orca");
    expect(container.textContent).toContain("Byreal");
    expect(container.textContent).not.toMatch(/same-stock/i);
    expect(container.textContent).not.toContain("RWA pairs on Solana and Robinhood Chain");
    expect(container.querySelector(".bg-cream")).toBeNull();
  });

  it("passes initialQuery through to the pool list", async () => {
    await act(async () => { root.render(createElement(EvmWalletProvider, { enabled: false, session: createEvmSession({ discover }) },
      createElement(PoolsPage, { flags: { orca: false, meteora: false, rhc: true }, rhcSigningEnabled: true, initialQuery: "tesla" }))); });
    expect(seen.initialQuery.at(-1)).toBe("tesla");
  });

  it("passes the server snapshot's APRs through to the pool list", async () => {
    const snapshotApr = { "solana:spcx-byreal": 21.92 };
    await act(async () => { root.render(createElement(EvmWalletProvider, { enabled: false, session: createEvmSession({ discover }) },
      createElement(PoolsPage, { flags: { orca: false, meteora: false, rhc: true }, rhcSigningEnabled: true, snapshotApr }))); });
    expect(seen.snapshotApr.at(-1)).toBe(snapshotApr);
  });

  it("passes a calc deep link through to the pool list", async () => {
    await act(async () => { root.render(createElement(EvmWalletProvider, { enabled: false, session: createEvmSession({ discover }) },
      createElement(PoolsPage, { flags: { orca: false, meteora: false, rhc: true }, rhcSigningEnabled: true, deepLinkCalc: "spcxA" }))); });
    expect(seen.deepLinkCalc.at(-1)).toBe("spcxA");
  });

  it("lists the pools, passes the deep link, and opens a Robinhood Chain pool in a MetaMask dialog with no Solana content", async () => {
    await act(async () => { root.render(createElement(EvmWalletProvider, { enabled: false, session: createEvmSession({ discover }) },
      createElement(PoolsPage, { flags: { orca: false, meteora: false, rhc: true }, rhcSigningEnabled: true, deepLinkPool: "0xpool" }))); });
    expect(container.querySelector("#pools")).not.toBeNull();
    expect(seen.deepLink.at(-1)).toBe("0xpool");
    expect(container.querySelector("[role=dialog]")).toBeNull();
    await act(async () => { seen.openRhc!({ pool: { poolId: "0xpool" } }); });
    const dialog = container.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Create position");
    expect(dialog.textContent).toContain("Robinhood Chain");
    expect(dialog.textContent).not.toMatch(/Solana|Phantom|Raydium/);
    expect(seen.panel).toHaveBeenLastCalledWith(expect.objectContaining({ autoConnect: false, showPositions: false, signingEnabled: true, initialWallet: null }));
    await act(async () => { container.querySelector<HTMLButtonElement>("button[aria-label='Close']")!.click(); });
    expect(container.querySelector("[role=dialog]")).toBeNull();
  });

  it("the dialog connects the shared EVM session and reuses it on the next open (no second prompt)", async () => {
    const session = createEvmSession({ discover });
    await act(async () => { root.render(createElement(EvmWalletProvider, { enabled: false, session },
      createElement(PoolsPage, { flags: { orca: false, meteora: false, rhc: true }, rhcSigningEnabled: true }))); });
    await act(async () => { seen.openRhc!({ pool: { poolId: "0xpool" } }); });
    const first = seen.panel.mock.lastCall![0] as { connectWallet: () => Promise<unknown> };
    await act(async () => { await first.connectWallet(); });
    expect(session.getState().wallet?.address).toBe(USER);
    expect(seen.panel).toHaveBeenLastCalledWith(expect.objectContaining({ initialWallet: session.getState().wallet, autoConnect: false }));
    await act(async () => { container.querySelector<HTMLButtonElement>("button[aria-label='Close']")!.click(); });
    await act(async () => { seen.openRhc!({ pool: { poolId: "0xpool" } }); });
    expect(seen.panel).toHaveBeenLastCalledWith(expect.objectContaining({ initialWallet: session.getState().wallet, autoConnect: false }));
  });
});

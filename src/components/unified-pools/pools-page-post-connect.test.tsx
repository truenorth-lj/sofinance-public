// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({
  autoOpenFlagship: [] as boolean[],
  preview: [] as unknown[],
  connected: true,
  address: "Wallet1111111111111111111111111111111111111" as string | null,
}));

vi.mock("../ink", () => ({
  InkShell: ({ children }: { children: unknown }) => createElement("main", null, children as never),
}));
vi.mock("../site-header", () => ({ SiteHeader: () => null }));
vi.mock("../site-footer", () => ({ SiteFooter: () => null }));
vi.mock("../wallet-connection", () => ({
  useWalletConnection: () => ({
    address: seen.address,
    connected: seen.connected,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
}));
vi.mock("./unified-pools-panel", () => ({
  UnifiedPoolsPanel: (props: { autoOpenFlagship?: boolean; preview?: unknown }) => {
    seen.autoOpenFlagship.push(Boolean(props.autoOpenFlagship));
    seen.preview.push(props.preview);
    return createElement("section", { id: "pools" });
  },
}));

import { PoolsPage } from "./pools-page";
import { LocaleProvider } from "@/i18n/locale-context";
import { EvmWalletProvider } from "../evm-wallet-connection";
import { createEvmSession } from "@/lib/rhc-wallet/evm-session";

const discover = async () => [];

let container: HTMLDivElement;
let root: Root;
let walletPositions: unknown[];
let holdWallet: Promise<void> | null;
let releaseWallet: (() => void) | null;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  seen.autoOpenFlagship = [];
  seen.preview = [];
  seen.connected = true;
  seen.address = "Wallet1111111111111111111111111111111111111";
  walletPositions = [];
  holdWallet = null;
  releaseWallet = null;
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("/api/wallet")) {
      if (holdWallet) await holdWallet;
      return Response.json({ positions: walletPositions });
    }
    if (url.includes("/positions")) return Response.json({ positions: [] });
    return Response.json({ pairs: [] });
  }));
});

afterEach(async () => {
  releaseWallet?.();
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

async function renderPage(props: { deepLinkPool?: string } = {}) {
  await act(async () => {
    root.render(
      <LocaleProvider locale="en">
        <EvmWalletProvider enabled={false} session={createEvmSession({ discover })}>
          <PoolsPage flags={{ orca: false, meteora: false, rhc: true }} rhcSigningEnabled deepLinkPool={props.deepLinkPool} />
        </EvmWalletProvider>
      </LocaleProvider>,
    );
  });
}

async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}

describe("PoolsPage post-connect guidance", () => {
  it("does not flash the zero-position banner or auto-open while positions are loading", async () => {
    holdWallet = new Promise((resolve) => { releaseWallet = resolve; });
    await renderPage();
    await settle();
    const banner = container.querySelector('[data-testid="pools-wallet-connected-banner"]');
    expect(banner?.getAttribute("data-guidance")).toBe("loading");
    expect(banner?.textContent).toContain("checking your positions");
    expect(banner?.textContent).not.toContain("pick a pool below");
    expect(seen.autoOpenFlagship.at(-1)).toBe(false);
    expect(container.querySelector('[data-testid="pools-wallet-compound-all"]')).toBeNull();
  });

  it("shows Compound all and Add liquidity when the connected wallet has active positions", async () => {
    walletPositions = [{ positionMint: "Mint111", poolId: "spcxA", liquidity: "25" }];
    await renderPage();
    await settle();
    const banner = container.querySelector('[data-testid="pools-wallet-connected-banner"]');
    expect(banner?.getAttribute("data-guidance")).toBe("has-positions");
    expect((banner!.querySelector('[data-testid="pools-wallet-compound-all"]') as HTMLAnchorElement).getAttribute("href"))
      .toBe("/app/portfolio?compoundAll=1");
    expect((banner!.querySelector('[data-testid="pools-wallet-add-liquidity"]') as HTMLAnchorElement).getAttribute("href"))
      .toBe("/app/portfolio?position=raydium-clmm%3AMint111&add=1");
    expect(seen.autoOpenFlagship.at(-1)).toBe(false);
  });

  it("auto-opens the flagship preview after a confirmed zero-position scan", async () => {
    walletPositions = [];
    await renderPage();
    await settle();
    expect(container.querySelector('[data-testid="pools-wallet-connected-banner"]')?.getAttribute("data-guidance")).toBe("zero-positions");
    expect(seen.autoOpenFlagship.at(-1)).toBe(true);
    expect(seen.preview.at(-1)).toEqual({ amount: "100", preset: "tight" });
  });

  it("does not auto-open the flagship preview when the visitor arrived via a pool deep link", async () => {
    walletPositions = [];
    await renderPage({ deepLinkPool: "tsla" });
    await settle();
    expect(seen.autoOpenFlagship.at(-1)).toBe(false);
  });

  it("does not auto-open again after the banner is dismissed", async () => {
    walletPositions = [];
    await renderPage();
    await settle();
    expect(seen.autoOpenFlagship.at(-1)).toBe(true);
    const dismiss = container.querySelector('[data-testid="pools-wallet-connected-banner"] button') as HTMLButtonElement;
    await act(async () => { dismiss.click(); });
    expect(container.querySelector('[data-testid="pools-wallet-connected-banner"]')).toBeNull();
    expect(seen.autoOpenFlagship.at(-1)).toBe(false);
  });

  it("does not auto-open the flagship preview after the visitor dismissed it this session", async () => {
    sessionStorage.setItem("sofinance.pools.post-connect-preview", "1");
    walletPositions = [];
    await renderPage();
    await settle();
    expect(container.querySelector('[data-testid="pools-wallet-connected-banner"]')?.getAttribute("data-guidance")).toBe("zero-positions");
    expect(seen.autoOpenFlagship.at(-1)).toBe(false);
  });

  it("does not treat a failed position scan as zero positions or auto-open a preview", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/wallet")) return Response.json({ error: "nope" }, { status: 503 });
      if (url.includes("/positions")) return Response.json({ positions: [] });
      return Response.json({ pairs: [] });
    }));
    await renderPage();
    await settle();
    expect(container.querySelector('[data-testid="pools-wallet-connected-banner"]')?.getAttribute("data-guidance")).toBe("error");
    expect(seen.autoOpenFlagship.at(-1)).toBe(false);
    expect(container.querySelector('[data-testid="pools-wallet-compound-all"]')).toBeNull();
  });
});

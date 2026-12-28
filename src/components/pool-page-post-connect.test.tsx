// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/range-apr/use-pool-range-apr", async () => {
  const { tslaPayload } = await import("@/lib/range-apr/tsla-payload.fixture");
  return { usePoolRangeApr: () => ({ status: "ready" as const, data: tslaPayload }) };
});

import { LocaleProvider } from "@/i18n/locale-context";
import type { HomepagePool } from "@/lib/homepage-pools";
import { publicPoolPageModel } from "@/lib/public-pool-pages";
import { homepageWallet } from "./homepage-wallet";
import { PoolPagePostConnect } from "./pool-page-post-connect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pool: HomepagePool = {
  key: "solana:tsla-raydium",
  chain: "solana",
  protocol: "raydium-clmm",
  poolAddress: "tsla-raydium",
  pairLabel: "TSLAx/TSLA",
  symbolA: "TSLAx",
  symbolB: "TSLA",
  nameA: "TSLAx",
  nameB: "TSLA",
  mintA: "TSLAx-mint",
  mintB: "TSLA-mint",
  feeTierBps: 25,
  tvlUsd: 80_000,
  volume24hUsd: 2_000,
  poolFeeApr24hPct: 12,
};
const model = publicPoolPageModel(pool, 10.5, "tsla-tslax");
const WALLET = "Wallet1111111111111111111111111111111111111";

let container: HTMLDivElement;
let root: Root;
let walletPositions: unknown[];
let holdWallet: Promise<void> | null;
let releaseWallet: (() => void) | null;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  walletPositions = [];
  holdWallet = null;
  releaseWallet = null;
  sessionStorage.clear();
  homepageWallet.reset();
  homepageWallet.report(WALLET);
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
  homepageWallet.reset();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

async function renderPage() {
  await act(async () => {
    root.render(
      <LocaleProvider locale="en">
        <PoolPagePostConnect model={model}>
          <span>Open position</span>
        </PoolPagePostConnect>
      </LocaleProvider>,
    );
  });
}

async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
}

describe("PoolPagePostConnect", () => {
  it("does not expand the preview while positions are loading", async () => {
    holdWallet = new Promise((resolve) => { releaseWallet = resolve; });
    await renderPage();
    await settle();
    expect(container.querySelector('[data-testid="pools-wallet-connected-banner"]')?.getAttribute("data-guidance")).toBe("loading");
    expect(container.querySelector('[data-testid="pool-page-plan-dialog"]')).toBeNull();
  });

  it("shows Compound all and Add liquidity when the wallet has active positions", async () => {
    walletPositions = [{ positionMint: "Mint111", poolId: "tsla-raydium", liquidity: "25" }];
    await renderPage();
    await settle();
    const banner = container.querySelector('[data-testid="pools-wallet-connected-banner"]');
    expect(banner?.getAttribute("data-guidance")).toBe("has-positions");
    expect((banner!.querySelector('[data-testid="pools-wallet-compound-all"]') as HTMLAnchorElement).getAttribute("href"))
      .toBe("/app/portfolio?compoundAll=1");
    expect((banner!.querySelector('[data-testid="pools-wallet-add-liquidity"]') as HTMLAnchorElement).getAttribute("href"))
      .toBe("/app/portfolio?position=raydium-clmm%3AMint111&add=1");
    expect(container.querySelector('[data-testid="pool-page-plan-dialog"]')).toBeNull();
  });

  it("expands this pool's preview after a confirmed zero-position scan", async () => {
    await renderPage();
    await settle();
    const dialog = container.querySelector('[data-testid="pool-page-plan-dialog"]');
    expect(dialog).not.toBeNull();
    expect((dialog!.querySelector('[data-testid="pool-page-plan-amount"]') as HTMLInputElement).value).toBe("100");
  });

  it("does not re-expand the preview after the visitor dismissed it this session", async () => {
    sessionStorage.setItem("sofinance.pools.post-connect-preview", "1");
    await renderPage();
    await settle();
    expect(container.querySelector('[data-testid="pool-page-plan-dialog"]')).toBeNull();
  });
});

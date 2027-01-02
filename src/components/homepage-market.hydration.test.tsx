// @vitest-environment happy-dom
import { act, createElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toHomepagePoolsSnapshot, type HomepageSolanaRow } from "@/lib/homepage-pools";
import type { HomepageStocks } from "@/lib/stock-market/public";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}));
vi.mock("./range-apr/pool-range-apr-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./range-apr/pool-range-apr-client")>()),
  loadPoolRangeApr: () => new Promise(() => {}),
}));

import { LocaleProvider } from "@/i18n/locale-context";
import { HomepageMarketView } from "./homepage-market";

const row = (overrides: Partial<HomepageSolanaRow> = {}): HomepageSolanaRow => ({
  poolAddress: "spcx-pool",
  protocol: "raydium-clmm",
  nameA: "SpaceX xStock",
  nameB: "SpaceX",
  mintA: "mint-wrapped",
  mintB: "mint-plain",
  symbolA: "SPCXx",
  symbolB: "SPCX",
  wrappedSymbol: "SPCXx",
  plainSymbol: "SPCX",
  feeTierBps: 1,
  tvlUsd: 256_900,
  volume24hUsd: 888_000,
  estimatedFeeAprPct: 12.6,
  freezeRisk: true,
  token2022A: true,
  token2022B: true,
  ...overrides,
});

const snapshot = toHomepagePoolsSnapshot({
  solana: { pairs: [row()], fetchedAt: "2027-01-02T08:17:00.000Z", stale: false },
  apr7d: { "solana:spcx-pool": 18.4 },
});

const stocks: HomepageStocks = {
  snapshotAt: "2027-01-02T08:17:00.000Z",
  gainers: [{
    underlying: "TSLA",
    company: "Tesla",
    mint: "tsla-mint",
    symbol: "TSLAx",
    priceUsd: 248.12,
    change24hPct: 3.86,
    icon: null,
  }],
  stocks: [{
    underlying: "AAPL",
    company: "Apple",
    mint: "aapl-mint",
    symbol: "AAPLx",
    priceUsd: 190.5,
    change24hPct: -1.2,
    mcapUsd: 2_900_000_000_000,
    icon: null,
  }],
  buy: {},
};

const view = () => createElement(
  LocaleProvider,
  { locale: "en" as const, children: createElement(HomepageMarketView, { initialPools: snapshot, initialStocks: stocks }) },
);

let root: Root | null = null;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ pairs: [], rhc: [], updated: [] })));
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  container.remove();
  vi.unstubAllGlobals();
});

describe("homepage hydration", () => {
  it("hydrates the server snapshot with UTC times and en-US numbers, without a mismatch", async () => {
    const html = renderToString(view());
    expect(html).toContain("Updated 2027-01-02 08:17 UTC");
    expect(html).toContain("$256.9k");
    container.innerHTML = html;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable: unknown[] = [];
    await act(async () => {
      root = hydrateRoot(container, view(), { onRecoverableError: (error) => recoverable.push(error) });
    });
    expect(recoverable).toEqual([]);
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/hydrat|#418/i);
    expect(container.textContent).toContain("Updated 2027-01-02 08:17 UTC");
  });
});

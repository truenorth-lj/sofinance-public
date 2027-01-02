import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FEE_NOTE } from "@/lib/base-stock/copy";
import { US_STOCK_LP_MESSAGE } from "@/lib/base-stock/geoblock";
import type { ListedPool, RangeSuggestion } from "@/lib/base-stock/types";
import { BaseDemoView } from "./base-demo-view";

const aero: ListedPool = {
  token: "NVDAc", tokenName: "NVDAc", tokenAddress: "0xb20000000000000000000078ee7ce2fe4908108c",
  quote: "USDC", quoteAddress: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  venue: "aerodrome-slipstream", dexId: "aero-slipstream-base",
  poolId: "0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec",
  feeTier: "0.04% current fee", feeTierPct: 0.04, tvlUsd: 4_000_000, volume24hUsd: 30_000_000,
  volumeWindow: "24h", note: FEE_NOTE,
  verification: { indexer: "geckoterminal", coingeckoCoinId: "nvidia-coinbase-tokenized-stock", onchainSymbol: "NVDAc" },
};
const v4: ListedPool = { ...aero, venue: "uniswap-v4", dexId: "uniswap-v4-base", poolId: `0x${"ab".repeat(32)}`, feeTier: "0.2025% current", feeTierPct: 0.2025, tvlUsd: 62_000, volume24hUsd: 35_000 };

const range: RangeSuggestion = {
  status: "ready", reason: null, window: "7d", note: FEE_NOTE, priceUnit: "USDC per 1 NVDAc", center: 140, currentPrice: 129,
  presets: [
    { id: "tight", name: "Tight", targetCoverage: 0.5, priceLower: 179, priceUpper: 181, inRangeShare: 0.5, label: "In range 50% of the past 7 days" },
    { id: "standard", name: "Standard", targetCoverage: 0.8, priceLower: 175, priceUpper: 185, inRangeShare: 0.8, label: "In range 80% of the past 7 days" },
    { id: "wide", name: "Wide", targetCoverage: 0.95, priceLower: 170, priceUpper: 190, inRangeShare: 0.95, label: "In range 95% of the past 7 days" },
  ],
  custom: { priceMin: 160, priceMax: 200, inRangeShare: 1, label: "In range 100% of the past 7 days" },
  session: { hoursInWindow: 168, includedHours: 30, offHours: 130, staleNavHours: 8, offHoursNote: "US market off-hours (outside 09:30-16:00 America/New_York on NYSE business days) are excluded.", staleNavNote: "Stale Chainlink NAV: an hourly close that matches the previous hour while the US market is open. Those hours are excluded." },
};

const noop = () => {};

describe("base demo page", () => {
  it("compares both venues and shows the suggested range", () => {
    const html = renderToStaticMarkup(createElement(BaseDemoView, {
      pools: [aero, v4], selectedToken: "NVDAc", selectedPoolId: aero.poolId, window: "7d", range,
      poolsError: null, rangeError: null, loadingPools: false, loadingRange: false,
      customMin: "160", customMax: "200", onToken: noop, onPool: noop, onWindow: noop, onCustomMin: noop, onCustomMax: noop, onCheckRange: noop,
    }));
    expect(html).toContain('data-testid="base-demo"');
    expect(html).toContain('data-testid="venue-aerodrome-slipstream"');
    expect(html).toContain('data-testid="venue-uniswap-v4"');
    expect(html).toContain("In range 80% of the past 7 days");
    expect(html).toContain("In range 100% of the past 7 days");
    expect(html).toContain("0.04% current fee");
    expect(html).toContain("0.2025% current");
    expect(html).toContain("Centre 140");
    expect(html).toContain("Current price 129");
    expect(html).toContain("Fees not guaranteed");
    expect(html).toContain("You keep the tokens in your own wallet.");
    expect(html).toContain("24h volume");
    expect(html).toContain("Stale Chainlink NAV");
    expect(html).toContain("0.30% while the US session is open");
    expect(html).toContain("1% while the US session is closed");
    expect(html).toContain("3% when the price feed is stale");
    expect(html).toContain('data-testid="tx-panel"');
    expect(html).toContain("Aerodrome Slipstream has no transaction on this page.");
    expect(html).not.toContain('data-testid="sign-testnet"');
    expect(html).not.toMatch(/backtest|\byield\b|\bAPY\b|auto-rebalance|open source/i);
  });

  it("hides the transaction builder for a US visitor", () => {
    const html = renderToStaticMarkup(createElement(BaseDemoView, {
      pools: [aero, v4], selectedToken: "NVDAc", selectedPoolId: v4.poolId, window: "7d", range,
      poolsError: null, rangeError: null, loadingPools: false, loadingRange: false,
      customMin: "", customMax: "", onToken: noop, onPool: noop, onWindow: noop, onCustomMin: noop, onCustomMax: noop, onCheckRange: noop,
      txBlocked: true, mode: "hook",
    }));
    expect(html).toContain('data-testid="tx-blocked"');
    expect(html).toContain(US_STOCK_LP_MESSAGE);
    expect(html).not.toContain('data-testid="tx-recipient"');
    expect(html).not.toContain('data-testid="sign-testnet"');
    expect(html).not.toContain('data-testid="unsigned-tx"');
  });

  it("shows the API refusal in the transaction panel", () => {
    const html = renderToStaticMarkup(createElement(BaseDemoView, {
      pools: [aero, v4], selectedToken: "NVDAc", selectedPoolId: v4.poolId, window: "7d", range,
      poolsError: null, rangeError: null, loadingPools: false, loadingRange: false,
      customMin: "", customMax: "", onToken: noop, onPool: noop, onWindow: noop, onCustomMin: noop, onCustomMax: noop, onCheckRange: noop,
      mode: "hook", txError: US_STOCK_LP_MESSAGE,
    }));
    expect(html).toContain('data-testid="tx-error"');
    expect(html).toContain('role="alert"');
    expect(html).toContain(US_STOCK_LP_MESSAGE);
    expect(html).not.toContain('data-testid="unsigned-tx"');
  });

  it("shows the unsigned-transaction form for the Stock Hours Hook", () => {
    const html = renderToStaticMarkup(createElement(BaseDemoView, {
      pools: [aero, v4], selectedToken: "NVDAc", selectedPoolId: v4.poolId, window: "7d", range,
      poolsError: null, rangeError: null, loadingPools: false, loadingRange: false,
      customMin: "", customMax: "", onToken: noop, onPool: noop, onWindow: noop, onCustomMin: noop, onCustomMax: noop, onCheckRange: noop,
      mode: "hook",
    }));
    expect(html).toContain('data-testid="tx-recipient"');
    expect(html).toContain("Base Sepolia test tokens");
    expect(html.match(/Showing this pool/g)).toHaveLength(1);
    expect(html).not.toContain('data-testid="sign-testnet"');
  });

  it("shows a stale last-good range with its explanation and as_of", () => {
    const asOf = "2026-12-09T21:00:00.000Z";
    const stale: RangeSuggestion = {
      ...range,
      stale: true,
      as_of: asOf,
      reason: `These range prices are from last-good hourly candles fetched at ${asOf}. Live price history was temporarily unavailable, so the figures may be out of date.`,
      degraded: `These range prices are from last-good hourly candles fetched at ${asOf}. Live price history was temporarily unavailable, so the figures may be out of date.`,
    };
    const html = renderToStaticMarkup(createElement(BaseDemoView, {
      pools: [aero, v4], selectedToken: "NVDAc", selectedPoolId: aero.poolId, window: "7d", range: stale,
      poolsError: null, rangeError: null, loadingPools: false, loadingRange: false,
      customMin: "", customMax: "", onToken: noop, onPool: noop, onWindow: noop, onCustomMin: noop, onCustomMax: noop, onCheckRange: noop,
    }));
    expect(html).toContain('data-testid="range-stale"');
    expect(html).toContain("may be out of date");
    expect(html).toContain(`Data as of ${asOf}`);
    expect(html).toContain("In range 80% of the past 7 days");
  });
});

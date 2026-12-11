import { describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import type { OpenPositionQuote } from "@sofinance/engine/open-types";
import type { WalletAsset } from "@sofinance/engine/wallet-types";
import type { HistoricalBand, SameAssetWidth } from "@/lib/range-apr/same-asset-presets";
import type { OpenPositionPair } from "../use-open-position-controller";
import {
  assetInputNote, openPickerMetadata, quoteCostSummary, quotedTickRange, roundedCapitalUsd, strategyDisplayBands,
  strategyTickRange, typedDepositAmount,
} from "./raydium-open-model";

const pair = {
  poolAddress: "pool", mintA: "mint-a", mintB: "mint-b", symbolA: "HOODx", symbolB: "HOOD",
  wrappedSymbol: "HOODx", plainSymbol: "HOOD", feeTierBps: 1, token2022A: true, token2022B: false, freezeRisk: true,
} as OpenPositionPair;

function quote(overrides: Partial<OpenPositionQuote> = {}): OpenPositionQuote {
  return {
    inputMint: "mint-a", inputKind: "token", requested: "120000000", roundtripCostInput: "1000000",
    rangePreset: "standard", tickLower: -26, tickUpper: 94, networkFeeLamportsEstimate: "50000",
    warnings: ["This range initializes tick array(s) for 1 SOL", "Token-2022 asset"],
    rent: { refundableLamports: "7800000", nonRefundableLamports: "1800000", walletTokenAccountLamports: "2000" },
    ...overrides,
  } as OpenPositionQuote;
}

function asset(mint: string, kind: "native" | "token" = "token"): WalletAsset {
  return { mint, kind, decimals: 6, tokenProgram: "token", amount: "1" } as unknown as WalletAsset;
}

describe("raydium open view model", () => {
  it("summarises the quote cost, input symbol, rent notes and upfront SOL", () => {
    const summary = quoteCostSummary(quote(), pair);
    expect(summary.totalCostPercent).toBe("0.83");
    expect(summary.inputSymbol).toBe("HOODx");
    expect(summary.detailWarnings).toEqual(["This range initializes tick array(s) for 1 SOL"]);
    expect(summary.upfrontCost).toBe(7_800_000n + 1_800_000n + 2_000n + 50_000n);
  });

  it("falls back to SOL, no percent and zero upfront cost without a quote or requested amount", () => {
    expect(quoteCostSummary(null, pair)).toEqual({ totalCostPercent: null, inputSymbol: "SOL", detailWarnings: [], upfrontCost: 0n });
    expect(quoteCostSummary(quote({ requested: "0" }), pair).totalCostPercent).toBeNull();
  });

  it("prices the quoted ticks only when the quote matches the selected preset", () => {
    expect(quotedTickRange(quote(), "standard")).toEqual({ tickLower: -26, tickUpper: 94 });
    expect(quotedTickRange(quote(), "wide")).toBeNull();
    expect(quotedTickRange(null, "standard")).toBeNull();
  });

  it("drops the strategy range for a custom range", () => {
    const range = { tickLower: 1, tickUpper: 5 };
    expect(strategyTickRange(range, "tight")).toEqual(range);
    expect(strategyTickRange(range, "custom")).toBeNull();
    expect(strategyTickRange(null, "tight")).toBeNull();
  });

  it("maps every historical width to its display band", () => {
    const band = (tickLower: number): HistoricalBand => ({
      tickLower, tickUpper: tickLower + 10, priceLower: 1, priceUpper: 2, coverage: 0.8, rawLower: 0.9, rawUpper: 2.1, center: 1.5,
    });
    const bands = { micro: band(1), tight: band(2), standard: band(3), wide: band(4) } satisfies Record<SameAssetWidth, HistoricalBand>;
    expect(strategyDisplayBands(bands)).toEqual({
      micro: { priceLower: 1, priceUpper: 2, tickLower: 1, tickUpper: 11 },
      tight: { priceLower: 1, priceUpper: 2, tickLower: 2, tickUpper: 12 },
      standard: { priceLower: 1, priceUpper: 2, tickLower: 3, tickUpper: 13 },
      wide: { priceLower: 1, priceUpper: 2, tickLower: 4, tickUpper: 14 },
    });
    expect(strategyDisplayBands(null)).toBeNull();
  });

  it("parses the typed amount and rounds the capital to cents", () => {
    expect(typedDepositAmount("1.5")).toBe(1.5);
    expect(typedDepositAmount("  ")).toBeNull();
    expect(typedDepositAmount("abc")).toBeNull();
    expect(roundedCapitalUsd(12.345)).toBe(12.35);
    expect(roundedCapitalUsd(null)).toBeNull();
  });

  it("labels SOL, USDC and pool tokens before remote metadata arrives", () => {
    const metadata = openPickerMetadata(pair, [asset(NATIVE_SOL_MINT, "native"), asset(USDC_MINT), asset("mint-a")], {});
    expect(metadata[NATIVE_SOL_MINT]?.name).toBe("Solana");
    expect(metadata[USDC_MINT]?.name).toBe("USD Coin");
    expect(metadata["mint-a"]?.symbol).toBe("HOODx");
  });

  it("reports no SOL input note for token-only inputs", () => {
    expect(assetInputNote([asset("mint-a")], pair)).toBeNull();
  });
});

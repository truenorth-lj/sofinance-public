import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { SOLANA_SWAP_FEE_POLICY } from "../fees";
import { BYREAL_CLMM_FEE_POLICY, BYREAL_SWAP_FEE_BPS } from "./fee-policy";
import { byrealFeeAprPct, parseGeckoPool } from "./pairs.server";

describe("Byreal fee policy", () => {
  it("keeps the 10 bps swap fee in its own object", () => {
    expect(BYREAL_CLMM_FEE_POLICY).not.toBe(SOLANA_SWAP_FEE_POLICY);
    expect(BYREAL_CLMM_FEE_POLICY.open).toEqual({ kind: "swap-input-bps", bps: BYREAL_SWAP_FEE_BPS });
    expect(BYREAL_CLMM_FEE_POLICY.add).toEqual({ kind: "swap-input-bps", bps: 10 });
    expect(BYREAL_CLMM_FEE_POLICY.withdrawPoolTokens).toEqual({ kind: "none" });
    expect(BYREAL_CLMM_FEE_POLICY.compound).toEqual({ kind: "swap-input-bps", bps: 10 });
    expect(BYREAL_CLMM_FEE_POLICY.claim).toEqual({ kind: "none" });
  });
});

describe("Byreal listed fee APR", () => {
  it("reads Gecko volume and ignores a venue fee figure", () => {
    const parsed = parseGeckoPool({
      data: {
        attributes: {
          volume_usd: { h24: "241379.5" },
          reserve_in_usd: "35581",
          base_token_price_usd: "131.7",
          quote_token_price_usd: "131.2",
          fee_usd: { h24: "999999" },
        },
        relationships: {
          base_token: { data: { id: "solana_SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb" } },
          quote_token: { data: { id: "solana_Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8" } },
        },
      },
    });
    expect(parsed.volume24hUsd).toBe(241379.5);
    expect(parsed.priceByMint.get("SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb")).toBe(131.7);
  });

  it("computes the listed APR from the on-chain fee, the LP share and Gecko volume", () => {
    const apr = byrealFeeAprPct({
      volume24hUsd: 241_379.5, tvlUsd: 35_581, poolTradeFeeRate: 0, configTradeFeeRate: 50, protocolFeeRate: 200_000, fundFeeRate: 0,
    });
    const fees = 241_379.5 * 0.00005 * 0.8;
    expect(apr).toBeCloseTo(fees / 35_581 * 365 * 100, 6);
  });

  it("returns null when volume is missing", () => {
    expect(byrealFeeAprPct({
      volume24hUsd: null, tvlUsd: 35_581, poolTradeFeeRate: 0, configTradeFeeRate: 50, protocolFeeRate: 200_000, fundFeeRate: 0,
    })).toBeNull();
  });
});

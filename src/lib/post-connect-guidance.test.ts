import { describe, expect, it } from "vitest";
import type { HomepagePool } from "@/lib/homepage-pools";
import { CONVERSION_PREVIEW } from "@/lib/flagship-same-stock-pool";
import {
  addLiquidityHref,
  compoundAllHref,
  decidePostConnectGuidance,
  flagshipPoolFromList,
  postConnectPreviewParams,
} from "./post-connect-guidance";

const base = {
  connected: true,
  loadState: "ready" as const,
  activeCount: 0,
  addPositionKey: "",
  dismissed: false,
  previewDismissed: false,
  userOpenedPool: false,
  explicitDeepLink: false,
};

const pool = (extra: Partial<HomepagePool> & Pick<HomepagePool, "key" | "protocol" | "poolAddress" | "symbolA" | "symbolB">): HomepagePool => ({
  chain: "solana",
  pairLabel: `${extra.symbolA}/${extra.symbolB}`,
  nameA: extra.symbolA,
  nameB: extra.symbolB,
  mintA: `${extra.symbolA}-mint`,
  mintB: `${extra.symbolB}-mint`,
  feeTierBps: 25,
  tvlUsd: 50_000,
  volume24hUsd: 2_000,
  poolFeeApr24hPct: 12,
  ...extra,
});

describe("decidePostConnectGuidance", () => {
  it("does not treat a loading scan as zero positions", () => {
    expect(decidePostConnectGuidance({ ...base, loadState: "loading" })).toEqual({ kind: "loading" });
    expect(decidePostConnectGuidance({ ...base, loadState: "idle" })).toEqual({ kind: "loading" });
  });

  it("does not auto-open or claim zero positions when the scan failed", () => {
    expect(decidePostConnectGuidance({ ...base, loadState: "error" })).toEqual({ kind: "error" });
  });

  it("points a wallet with active positions at Compound all and Add liquidity", () => {
    expect(decidePostConnectGuidance({ ...base, activeCount: 2, addPositionKey: "raydium-clmm:Mint111" }))
      .toEqual({ kind: "has-positions", addPositionKey: "raydium-clmm:Mint111" });
    expect(decidePostConnectGuidance({ ...base, activeCount: 1, addPositionKey: "" }))
      .toEqual({ kind: "has-positions", addPositionKey: "" });
  });

  it("auto-opens the flagship preview only after a confirmed zero-position scan", () => {
    expect(decidePostConnectGuidance(base)).toEqual({ kind: "zero-positions", autoOpenPreview: true });
  });

  it("does not auto-open after dismiss, a pool the visitor already opened, or an explicit deep link", () => {
    expect(decidePostConnectGuidance({ ...base, previewDismissed: true })).toEqual({ kind: "zero-positions", autoOpenPreview: false });
    expect(decidePostConnectGuidance({ ...base, userOpenedPool: true })).toEqual({ kind: "zero-positions", autoOpenPreview: false });
    expect(decidePostConnectGuidance({ ...base, explicitDeepLink: true })).toEqual({ kind: "zero-positions", autoOpenPreview: false });
  });

  it("hides guidance when disconnected or the banner was dismissed", () => {
    expect(decidePostConnectGuidance({ ...base, connected: false })).toEqual({ kind: "hidden" });
    expect(decidePostConnectGuidance({ ...base, dismissed: true })).toEqual({ kind: "hidden" });
  });
});

describe("flagship pool from the live list", () => {
  it("reuses the highest-TVL same-stock selector", () => {
    const tsla = pool({ key: "solana:tsla", protocol: "raydium-clmm", poolAddress: "tsla", symbolA: "TSLAx", symbolB: "TSLA", tvlUsd: 80_000 });
    const spcx = pool({ key: "solana:spcx", protocol: "raydium-clmm", poolAddress: "spcx", symbolA: "SPCXx", symbolB: "SPCX", tvlUsd: 200_000 });
    expect(flagshipPoolFromList([tsla, spcx])?.poolAddress).toBe("spcx");
  });
});

describe("post-connect preview and portfolio hrefs", () => {
  it("applies the conversion preview unless the URL already named amount or preset", () => {
    expect(postConnectPreviewParams({ amount: null, preset: null })).toEqual({ amount: CONVERSION_PREVIEW.amount, preset: CONVERSION_PREVIEW.preset });
    expect(postConnectPreviewParams({ amount: "50", preset: null })).toEqual({ amount: "50", preset: null });
  });

  it("links Compound all and Add liquidity to the existing Portfolio flows", () => {
    expect(compoundAllHref()).toBe("/app/portfolio?compoundAll=1");
    expect(addLiquidityHref("raydium-clmm:Mint111")).toBe("/app/portfolio?position=raydium-clmm%3AMint111&add=1");
  });
});

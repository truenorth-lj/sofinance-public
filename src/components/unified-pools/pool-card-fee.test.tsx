// @vitest-environment happy-dom

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { solanaPool, type SolanaPoolRow } from "@/lib/unified-pools/rows";
import { PoolCard } from "./pool-card";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: unknown }) => createElement("a", { href, ...rest }, children as never) }));

const row = (over: Partial<SolanaPoolRow>) => solanaPool({
  poolAddress: "nvda-pool", protocol: "orca-whirlpool", mintA: "mint-p", mintB: "mint-w", symbolA: "NVDA", symbolB: "NVDAx", wrappedSymbol: "NVDAx",
  plainSymbol: "NVDA", nameA: "NVDA", nameB: "NVDA xStock", feeTierBps: 4, tvlUsd: 86_000, volume24hUsd: 1_000, estimatedFeeAprPct: 1,
  token2022A: true, token2022B: true, freezeRisk: true, ...over,
} as SolanaPoolRow);

const feeOf = (pool: ReturnType<typeof solanaPool>) => {
  const html = renderToString(createElement(PoolCard, { pool, apr: undefined, icons: undefined, action: { kind: "none", reason: "Not yet" } }));
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const fee = [...doc.querySelectorAll("dl > div")].find((node) => node.querySelector("dt")?.textContent === "Fee");
  return fee?.querySelector("dd")?.textContent;
};

describe("PoolCard fee tier", () => {
  it("shows an adaptive-fee pool's tier as its base fee, and other pools' tier as before", () => {
    expect(feeOf(row({ adaptiveFee: true }))).toBe("4 bps base (adaptive)");
    expect(feeOf(row({}))).toBe("4 bps");
  });

  it("shows a live Base adaptive fee as the DEX pool fee", () => {
    const html = renderToString(createElement(PoolCard, {
      pool: { ...row({}), chain: "base", protocol: "aerodrome-slipstream", adaptiveFee: true, liveFee: true, feeTierBps: 0.32 },
      apr: undefined, icons: undefined, action: { kind: "none", reason: "Not yet" },
    }));
    expect(html).toContain("0.32 bps live (adaptive)");
  });

  it("shows pool-wide fee APR and hides Highest range when every range is capped or unavailable", () => {
    const html = renderToString(createElement(PoolCard, {
      pool: { ...row({}), chain: "base", protocol: "aerodrome-slipstream", adaptiveFee: true, liveFee: true, feeTierBps: 0.32 },
      apr: { status: "ready", aprPct: 1.53, rangeLabel: "", lowConfidence: false, avgDailyVolumeUsd: 1000, days: 7, poolWide: true, poolWideWindow: "7d" },
      icons: undefined, action: { kind: "none", reason: "Not yet" },
    }));
    expect(html).toContain("1.53%");
    expect(html).not.toContain("data-testid=\"highest-range\"");
    expect(html).not.toContain("Highest range");
  });
});

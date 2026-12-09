import { describe, expect, it } from "vitest";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import type { RwaPairRow } from "@/lib/rwa-pairs";
import { buildPoolMetricsCache } from "./portfolio-integration";
import { suggestionPoolAddress, suggestionTargets } from "./use-range-suggestion-data";

/** A base58-shaped address from a name (no 0, O, I or l). */
const addr = (name: string) => name.padEnd(44, "1");
const POOLS: Record<string, string> = {
  "raydium-clmm": addr("RaydiumPoo"), "meteora-dlmm": addr("MeteoraPoo"), "orca-whirlpool": addr("orcaPoo"), "byreal-clmm": addr("ByreaPoo"),
};

function position(source: string, over: Partial<UnifiedPosition> = {}): UnifiedPosition {
  return {
    key: source + ":mint", source, chain: "solana", nativeId: "mint", poolId: POOLS[source] ?? addr("OtherPoo"),
    tokenA: { id: addr("MintA"), symbol: "SPCX", decimals: 6 }, tokenB: { id: addr("MintB"), symbol: "SPCXx", decimals: 6 },
    range: { mode: "price", lower: 0.99, upper: 1, current: 1.01 }, rangeStatus: "above", liquidity: "1000", valueUsd: 10, native: {},
    ...over,
  } as UnifiedPosition;
}

describe("suggestionTargets", () => {
  const metrics = buildPoolMetricsCache([{ poolAddress: POOLS["meteora-dlmm"]!, symbolA: "SPCX", symbolB: "SPCXx" } as RwaPairRow]);

  it("loads history for out-of-range pools on all four venues, flagging the pools the pair list knows", () => {
    const targets = suggestionTargets(
      ["raydium-clmm", "meteora-dlmm", "orca-whirlpool", "byreal-clmm"].map((source) => position(source)),
      metrics,
    );
    expect(targets.map((target) => [target.protocol, target.rwaList])).toEqual([
      ["raydium-clmm", false], ["meteora-dlmm", true], ["orca-whirlpool", false], ["byreal-clmm", false],
    ]);
    expect(targets.every((target) => target.mintA === addr("MintA") && target.mintB === addr("MintB"))).toBe(true);
  });

  it("loads nothing for in-range, closed or non-Solana (0x) positions, so a healthy wallet makes no request", () => {
    expect(suggestionTargets([
      position("orca-whirlpool", { rangeStatus: "in" }),
      position("raydium-clmm", { liquidity: "0" }),
      position("uniswap-v4-rhc", {
        poolId: "0x8a1b2c3d4e5f60718293a4b5c6d7e8f901234567",
        tokenA: { id: "0x0000000000000000000000000000000000000000", symbol: "ETH", decimals: 18 },
      }),
    ], metrics)).toEqual([]);
  });

  it("asks once per pool and reads a protocol-prefixed pool id as its address", () => {
    const pair = [
      position("orca-whirlpool", { poolId: "orca-whirlpool:" + POOLS["orca-whirlpool"] }),
      position("orca-whirlpool", { key: "orca-whirlpool:two" }),
    ];
    expect(suggestionTargets(pair, metrics)).toHaveLength(1);
    expect(suggestionPoolAddress(pair[0]!)).toBe(POOLS["orca-whirlpool"]);
    expect(suggestionPoolAddress(pair[1]!)).toBe(POOLS["orca-whirlpool"]);
  });
});

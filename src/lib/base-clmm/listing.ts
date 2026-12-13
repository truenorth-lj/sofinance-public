import { basePoolsFor, displayToken, poolFeeApr24hPct, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";

export type BasePoolPair = {
  poolAddress: string;
  protocol: BaseVenueId;
  chain: "base";
  mintA: string;
  mintB: string;
  symbolA: string;
  symbolB: string;
  nameA: string;
  nameB: string;
  feeTierBps: number;
  adaptiveFee: boolean;
  tvlUsd: number;
  volume24hUsd: number;
  estimatedFeeAprPct: number;
};

export type BasePairsResult = { pairs: BasePoolPair[] };

/** The verified same-asset pools for one Base venue, with the figures the pool card draws. */
export function basePairs(venue: BaseVenueId): BasePairsResult {
  return {
    pairs: basePoolsFor(venue).map((pool) => {
      const a = displayToken(pool, "A");
      const b = displayToken(pool, "B");
      return {
        poolAddress: pool.poolId,
        protocol: pool.venue,
        chain: "base" as const,
        mintA: a.address,
        mintB: b.address,
        symbolA: pool.labelA,
        symbolB: pool.labelB,
        nameA: pool.labelA,
        nameB: pool.labelB,
        feeTierBps: pool.listedFeeBps,
        adaptiveFee: pool.adaptiveFee,
        tvlUsd: pool.tvlUsd,
        volume24hUsd: pool.volume24hUsd,
        estimatedFeeAprPct: poolFeeApr24hPct(pool),
      };
    }),
  };
}

import { basePoolsFor, displayToken, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import { liveFeeApr, readLiveBaseMarkets } from "./live";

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
  tvlUsd: number | null;
  volume24hUsd: number | null;
  estimatedFeeAprPct: number | null;
};

export type BasePairsResult = { pairs: BasePoolPair[] };

/** The verified same-asset pools for one Base venue. Missing live figures stay null so the card shows a dash. */
export async function basePairs(venue: BaseVenueId): Promise<BasePairsResult> {
  const markets = await readLiveBaseMarkets();
  return {
    pairs: basePoolsFor(venue).map((pool) => {
      const a = displayToken(pool, "A");
      const b = displayToken(pool, "B");
      const market = markets?.get(pool.poolId) ?? null;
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
        tvlUsd: market?.tvlUsd ?? null,
        volume24hUsd: market?.volume24hUsd ?? null,
        estimatedFeeAprPct: market ? liveFeeApr(pool, market) : null,
      };
    }),
  };
}

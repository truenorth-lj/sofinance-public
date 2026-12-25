import { basePoolsFor, displayToken, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import { readBasePoolFees } from "./fee";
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
  /** True when `feeTierBps` is the live on-chain pool fee. */
  liveFee?: boolean;
  /** True when the live fee read failed and a saved or listed fee is standing in. */
  feeDelayed?: boolean;
  tvlUsd: number | null;
  volume24hUsd: number | null;
  estimatedFeeAprPct: number | null;
};

export type BasePairsResult = { pairs: BasePoolPair[] };

/** The verified same-asset pools for one Base venue. Missing live figures stay null so the card shows a dash. */
export async function basePairs(venue: BaseVenueId): Promise<BasePairsResult> {
  const [markets, fees] = await Promise.all([readLiveBaseMarkets(), readBasePoolFees()]);
  return {
    pairs: basePoolsFor(venue).map((pool) => {
      const a = displayToken(pool, "A");
      const b = displayToken(pool, "B");
      const market = markets?.get(pool.poolId) ?? null;
      const fee = fees.get(pool.poolId);
      const feeBps = fee?.feeBps ?? pool.listedFeeBps;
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
        feeTierBps: feeBps,
        adaptiveFee: pool.adaptiveFee,
        ...(fee?.source === "live" ? { liveFee: true } : {}),
        ...(fee?.delayed ? { feeDelayed: true } : {}),
        tvlUsd: market?.tvlUsd ?? null,
        volume24hUsd: market?.volume24hUsd ?? null,
        estimatedFeeAprPct: market ? liveFeeApr(pool, market, feeBps, fee?.lpFeeFraction ?? 1) : null,
      };
    }),
  };
}

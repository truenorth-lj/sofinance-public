import "@/lib/engine-host";
import { uiPriceBPerAFromTick } from "@sofinance/engine/position-performance-math";
import { NEAR_EDGE_RANGE_FRACTION } from "@/lib/near-edge-fraction";

export type RangeSide = "below" | "inside" | "above";

export type PositionRangeStatus = {
  rangeSide: RangeSide;
  inRange: boolean;
  nearEdge: boolean;
  edge: "lower" | "upper" | null;
  priceBPerA: number;
  priceLower: number;
  priceUpper: number;
  /** Distance to each edge as a percent of the range width (not of price). */
  distanceToLowerPct: number | null;
  distanceToUpperPct: number | null;
  /** True price distances: (price - lower) / lower and (upper - price) / upper. */
  distanceToLowerPricePct: number | null;
  distanceToUpperPricePct: number | null;
  priceSource: "on-chain" | "unknown";
};

export function rangeStatusFromPrice(input: {
  priceBPerA: number;
  tickLower: number;
  tickUpper: number;
  decimalsA: number;
  decimalsB: number;
  nearEdgeFraction?: number;
  priceSource?: PositionRangeStatus["priceSource"];
}): PositionRangeStatus {
  if (!Number.isFinite(input.priceBPerA) || input.priceBPerA <= 0) {
    throw new Error("Price must be a positive B-per-A value");
  }
  const priceLower = uiPriceBPerAFromTick(input.tickLower, input.decimalsA, input.decimalsB);
  const priceUpper = uiPriceBPerAFromTick(input.tickUpper, input.decimalsA, input.decimalsB);
  if (!(priceUpper > priceLower)) throw new Error("Invalid position ticks range");

  const price = input.priceBPerA;
  let rangeSide: RangeSide;
  if (price <= priceLower) rangeSide = "below";
  else if (price >= priceUpper) rangeSide = "above";
  else rangeSide = "inside";

  const width = priceUpper - priceLower;
  const band = width * (input.nearEdgeFraction ?? NEAR_EDGE_RANGE_FRACTION);
  const distLower = price - priceLower;
  const distUpper = priceUpper - price;
  let nearEdge = false;
  let edge: "lower" | "upper" | null = null;
  if (rangeSide === "inside" && band > 0) {
    if (distLower <= band || distUpper <= band) {
      nearEdge = true;
      edge = distLower <= distUpper ? "lower" : "upper";
    }
  }

  return {
    rangeSide,
    inRange: rangeSide === "inside",
    nearEdge,
    edge,
    priceBPerA: price,
    priceLower,
    priceUpper,
    distanceToLowerPct: width > 0 ? (distLower / width) * 100 : null,
    distanceToUpperPct: width > 0 ? (distUpper / width) * 100 : null,
    distanceToLowerPricePct: priceLower > 0 ? (distLower / priceLower) * 100 : null,
    distanceToUpperPricePct: priceUpper > 0 ? (distUpper / priceUpper) * 100 : null,
    priceSource: input.priceSource ?? "unknown",
  };
}

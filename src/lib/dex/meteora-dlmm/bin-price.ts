/**
 * DLMM bin ↔ UI price. Client-safe: no SDK, no server, no CLMM tick math.
 * UI price (token Y per token X) at the lower edge of a bin is
 * (1 + binStep / 10_000) ^ binId * 10 ^ (decimalsX - decimalsY).
 */

export function meteoraBinUiPrice(binId: number, binStep: number, decimalsX: number, decimalsY: number) {
  return (1 + binStep / 10_000) ** binId * 10 ** (decimalsX - decimalsY);
}

/** Nearest bin id whose lower-edge UI price (Y per X) is `price`. */
export function meteoraBinIdAtPrice(price: number, binStep: number, decimalsX: number, decimalsY: number) {
  if (!(price > 0) || !(binStep > 0)) throw new Error("Price and bin step must be positive");
  return Math.round(Math.log(price / 10 ** (decimalsX - decimalsY)) / Math.log1p(binStep / 10_000));
}

function binEdge(price: number, binStep: number, decimalsX: number, decimalsY: number, edge: "floor" | "ceil") {
  const id = Math.log(price / 10 ** (decimalsX - decimalsY)) / Math.log1p(binStep / 10_000);
  return edge === "floor" ? Math.floor(id) : Math.ceil(id);
}

const HALF_BPS = { tight: 5, standard: 30, wide: 100 } as const;

export type MeteoraStrategyBinInput = {
  strategy: "market-centered" | "fair-centered" | "cover-both";
  width: "micro" | "tight" | "standard" | "wide";
  marketPrice: number;
  fairPrice: number;
  step: number;
  decimalsA: number;
  decimalsB: number;
};

/**
 * Same-asset band in bin ids (inclusive). Micro is the centre bin ± 2.
 * Cover-both spans both prices; micro adds 2 bins outside that span, and the percent widths add their buffer.
 */
export function meteoraSameAssetBins(input: MeteoraStrategyBinInput): { lower: number; upper: number } {
  const { strategy, width, marketPrice, fairPrice, step, decimalsA, decimalsB } = input;
  const floor = (price: number) => binEdge(price, step, decimalsA, decimalsB, "floor");
  const ceil = (price: number) => binEdge(price, step, decimalsA, decimalsB, "ceil");
  let lower: number;
  let upper: number;
  if (width === "micro") {
    if (strategy === "cover-both") {
      lower = Math.min(floor(fairPrice), floor(marketPrice)) - 2;
      upper = Math.max(ceil(fairPrice), ceil(marketPrice)) + 2;
    } else {
      const center = meteoraBinIdAtPrice(strategy === "fair-centered" ? fairPrice : marketPrice, step, decimalsA, decimalsB);
      lower = center - 2;
      upper = center + 2;
    }
  } else if (strategy === "cover-both") {
    const lowPrice = Math.min(fairPrice, marketPrice) * (1 - HALF_BPS[width] / 10_000);
    const highPrice = Math.max(fairPrice, marketPrice) * (1 + HALF_BPS[width] / 10_000);
    lower = floor(lowPrice);
    upper = ceil(highPrice);
  } else {
    const center = strategy === "fair-centered" ? fairPrice : marketPrice;
    lower = floor(center * (1 - HALF_BPS[width] / 10_000));
    upper = ceil(center * (1 + HALF_BPS[width] / 10_000));
  }
  if (lower > upper) upper = lower;
  return { lower, upper };
}

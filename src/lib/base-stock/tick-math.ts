/**
 * Tick and liquidity math from the Stock Hours Hook MCP (`mcp/positions.py`).
 * Same bit constants as Uniswap TickMath. No RPC and no key.
 */

const Q96 = 1n << 96n;
const MIN_TICK = -887272;
const MAX_TICK = 887272;

const TICK_MULTIPLIERS = [
  0xFFFcb933bd6fad37aa2d162d1a594001n,
  0xFFF97272373d413259a46990580e213an,
  0xFFF2e50f5f656932ef12357cf3c7fdccn,
  0xFFE5caca7e10e4e61c3624eaa0941cd0n,
  0xFFCB9843d60f6159c9db58835c926644n,
  0xFF973b41fa98c081472e6896dfb254c0n,
  0xFF2ea16466c96a3843ec78b326b52861n,
  0xFE5dee046a99a2a811c461f1969c3053n,
  0xFCBE86c7900a88aedcffc83b479aa3a4n,
  0xF987a7253ac413176f2b074cf7815e54n,
  0xF3392b0822b70005940c7a398e4b70f3n,
  0xE7159475a2c29b7443b29c7fa6e889d9n,
  0xD097f3bdfd2022b8845ad8f792aa5825n,
  0xA9f746462d870fdf8a65dc1f90e061e5n,
  0x70d869a156d2a1b890bb3df62baf32f7n,
  0x31be135f97d08fd981231505542fcfa6n,
  0x9aa508b5b7a84e1c677de54f3e99bc9n,
  0x5d6af8dedb81196699c329225ee604n,
  0x2216e584f5fa1ea926041bedfe98n,
  0x48a170391f7dc42444e8fa2n,
] as const;

export function sqrtPriceAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) {
    throw new Error("tick is outside the Uniswap range");
  }
  const absTick = Math.abs(tick);
  let price = 1n << 128n;
  for (let shift = 0; shift < TICK_MULTIPLIERS.length; shift += 1) {
    if ((absTick & (1 << shift)) !== 0) price = (price * TICK_MULTIPLIERS[shift]!) >> 128n;
  }
  if (tick > 0) price = ((1n << 256n) - 1n) / price;
  return (price + (1n << 32n) - 1n) >> 32n;
}

function mulDiv(a: bigint, b: bigint, denominator: bigint): bigint {
  return (a * b) / denominator;
}

function liquidity0(sqrtA: bigint, sqrtB: bigint, amount0: bigint): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  if (sqrtB === sqrtA) return 0n;
  const intermediate = mulDiv(sqrtA, sqrtB, Q96);
  return mulDiv(amount0, intermediate, sqrtB - sqrtA);
}

function liquidity1(sqrtA: bigint, sqrtB: bigint, amount1: bigint): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  if (sqrtB === sqrtA) return 0n;
  return mulDiv(amount1, Q96, sqrtB - sqrtA);
}

/** Liquidity minted by amount0 and amount1 at sqrtPriceX96 inside [lower, upper]. */
export function liquidityForAmounts(
  sqrtPrice: bigint,
  sqrtLower: bigint,
  sqrtUpper: bigint,
  amount0: bigint,
  amount1: bigint,
): bigint {
  if (sqrtLower > sqrtUpper) [sqrtLower, sqrtUpper] = [sqrtUpper, sqrtLower];
  if (sqrtPrice <= sqrtLower) return liquidity0(sqrtLower, sqrtUpper, amount0);
  if (sqrtPrice < sqrtUpper) return min(liquidity0(sqrtPrice, sqrtUpper, amount0), liquidity1(sqrtLower, sqrtPrice, amount1));
  return liquidity1(sqrtLower, sqrtUpper, amount1);
}

function min(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}

function divRoundUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  return (numerator + denominator - 1n) / denominator;
}

/** Token amounts a mint pulls for `liquidity` at `sqrtPrice`, rounded up. */
export function amountsForLiquidity(
  sqrtPrice: bigint,
  sqrtLower: bigint,
  sqrtUpper: bigint,
  liquidity: bigint,
): { amount0: bigint; amount1: bigint } {
  if (sqrtLower > sqrtUpper) [sqrtLower, sqrtUpper] = [sqrtUpper, sqrtLower];
  if (liquidity <= 0n) return { amount0: 0n, amount1: 0n };
  if (sqrtPrice <= sqrtLower) return { amount0: amount0For(sqrtLower, sqrtUpper, liquidity), amount1: 0n };
  if (sqrtPrice >= sqrtUpper) return { amount0: 0n, amount1: amount1For(sqrtLower, sqrtUpper, liquidity) };
  return {
    amount0: amount0For(sqrtPrice, sqrtUpper, liquidity),
    amount1: amount1For(sqrtLower, sqrtPrice, liquidity),
  };
}

function amount0For(sqrtA: bigint, sqrtB: bigint, liquidity: bigint): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  if (sqrtA === 0n || sqrtB === sqrtA) return 0n;
  return divRoundUp((liquidity << 96n) * (sqrtB - sqrtA), sqrtB * sqrtA);
}

function amount1For(sqrtA: bigint, sqrtB: bigint, liquidity: bigint): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  return divRoundUp(liquidity * (sqrtB - sqrtA), Q96);
}

/**
 * Default price band for the amounts a mint may pull.
 * 50 bps is about 50 ticks, past the ~1.7-tick rise that makes a 3% pad on the spot amounts too small.
 */
export const DEFAULT_SLIPPAGE_BPS = 50;
export const MAX_SLIPPAGE_BPS = 1_000;

const SQRT_SCALE = 1n << 256n;

function isqrt(value: bigint): bigint {
  if (value < 2n) return value;
  let x = 1n << (BigInt(value.toString(2).length + 1) >> 1n);
  let y = (x + value / x) >> 1n;
  while (y < x) {
    x = y;
    y = (x + value / x) >> 1n;
  }
  return x;
}

/** sqrtPrice moved by `slippageBps` in either direction. */
export function sqrtPriceBand(sqrtPrice: bigint, slippageBps: number): { low: bigint; high: bigint } {
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10_000) {
    throw new Error("slippageBps must be an integer from 0 to 10000");
  }
  if (sqrtPrice <= 0n) throw new Error("sqrt price must be positive");
  if (slippageBps === 0) return { low: sqrtPrice, high: sqrtPrice };
  const sqrtNumer = isqrt(BigInt(10_000 + slippageBps) * SQRT_SCALE);
  const sqrtDenom = isqrt(10_000n * SQRT_SCALE);
  const high = sqrtPrice * sqrtNumer / sqrtDenom;
  const low = sqrtPrice * sqrtDenom / sqrtNumer;
  return { low: low > 0n ? low : 1n, high: high > 0n ? high : sqrtPrice };
}

/**
 * Largest token0 and token1 a mint of `liquidity` can pull inside the slippage band.
 * Token0 is largest at the low price and token1 at the high price, including outside the position.
 * One extra base unit covers the round-up at the band edge.
 */
export function amountMaxForLiquidity(
  sqrtPrice: bigint,
  sqrtLower: bigint,
  sqrtUpper: bigint,
  liquidity: bigint,
  slippageBps: number,
): { amount0Max: bigint; amount1Max: bigint } {
  const band = sqrtPriceBand(sqrtPrice, slippageBps);
  const amount0 = amountsForLiquidity(band.low, sqrtLower, sqrtUpper, liquidity).amount0;
  const amount1 = amountsForLiquidity(band.high, sqrtLower, sqrtUpper, liquidity).amount1;
  return {
    amount0Max: amount0 === 0n ? 0n : amount0 + 1n,
    amount1Max: amount1 === 0n ? 0n : amount1 + 1n,
  };
}

export function alignTicks(lower: number, upper: number, spacing: number): { tickLower: number; tickUpper: number } {
  if (!Number.isInteger(spacing) || spacing <= 0) throw new Error("tick spacing must be positive");
  if (!Number.isInteger(lower) || !Number.isInteger(upper)) throw new Error("ticks must be integers");
  const tickLower = Math.floor(lower / spacing) * spacing;
  let tickUpper = Math.ceil(upper / spacing) * spacing;
  if (tickUpper <= tickLower) tickUpper = tickLower + spacing;
  if (tickLower < MIN_TICK || tickUpper > MAX_TICK) throw new Error("tick is outside the Uniswap range");
  return { tickLower, tickUpper };
}

/** Price is token1 per 1 token0. Ticks are aligned to the pool spacing. */
export function ticksForPrices(priceLower: number, priceUpper: number, spacing: number): { tickLower: number; tickUpper: number } {
  if (!(priceLower > 0) || !(priceUpper > priceLower)) throw new Error("priceMax must be above priceMin");
  const rawLower = Math.floor(Math.log(priceLower) / Math.log(1.0001));
  const rawUpper = Math.ceil(Math.log(priceUpper) / Math.log(1.0001));
  return alignTicks(rawLower, rawUpper, spacing);
}

import { getAddress, type Address } from "viem";
import { BASE_SWAP_FEE_BPS } from "./addresses";

export type BaseVenueId = "aerodrome-slipstream" | "uniswap-v3-base" | "uniswap-v4-base";

export type BaseToken = {
  address: Address;
  symbol: string;
  decimals: number;
};

/**
 * One verified Base mainnet same-asset pool.
 * `token0` / `token1` are the on-chain order. `labelA` / `labelB` are the names shown on `/pools`.
 * `listedFeeBps` is the published fallback tier (1 bp = 0.01%) used only when a live `fee()` read and every
 * saved observation are missing. Aerodrome's on-chain `fee()` moves; `feePips` is the fee used when a mint
 * or swap must name one, and `tickSpacing` is what Slipstream mint uses.
 * `tickCurrent` and `sqrtPriceX96` are the 2026-12-13 chain read used by offline tests.
 * Listings, quotes and APR read the live pool. They do not display these as a fresh snapshot.
 */
export type BasePool = {
  venue: BaseVenueId;
  /** GeckoTerminal dex id for this pool's venue. */
  geckoId: "aero-slipstream-base" | "uniswap-v3-base" | "uniswap-v4-base";
  poolId: string;
  labelA: string;
  labelB: string;
  token0: BaseToken;
  token1: BaseToken;
  listedFeeBps: number;
  feePips: number;
  tickSpacing: number;
  tickCurrent: number;
  sqrtPriceX96: bigint;
  hooks: Address;
  adaptiveFee: boolean;
};

const token = (address: string, symbol: string, decimals: number): BaseToken => ({
  address: getAddress(address), symbol, decimals,
});

const ZERO = getAddress("0x0000000000000000000000000000000000000000");
const WETH = token("0x4200000000000000000000000000000000000006", "WETH", 18);
const USDC = token("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "USDC", 6);
const CBBTC = token("0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", "cbBTC", 8);
const WBTC = token("0x0555E30da8f98308EdB960aa94C0Db47230d2B9c", "WBTC", 8);

export const BASE_POOLS: readonly BasePool[] = Object.freeze([
  Object.freeze({
    venue: "aerodrome-slipstream", geckoId: "aero-slipstream-base",
    poolId: "0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6",
    labelA: "LBTC", labelB: "cbBTC",
    token0: CBBTC, token1: token("0xecAc9C5F704e954931349Da37F60E39f515c11c1", "LBTC", 8),
    listedFeeBps: 1, feePips: 200, tickSpacing: 1, tickCurrent: -12,
    sqrtPriceX96: 79180775614932203580176232090n, hooks: ZERO, adaptiveFee: true,
  }),
  Object.freeze({
    venue: "aerodrome-slipstream", geckoId: "aero-slipstream-base",
    poolId: "0x03bf20662f76312aec31ef28d4a024e1eca108af",
    labelA: "cbETH", labelB: "WETH",
    token0: token("0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22", "cbETH", 18), token1: WETH,
    listedFeeBps: 4.1, feePips: 40, tickSpacing: 1, tickCurrent: 1355,
    sqrtPriceX96: 84783340572523936067076156089n, hooks: ZERO, adaptiveFee: true,
  }),
  Object.freeze({
    venue: "aerodrome-slipstream", geckoId: "aero-slipstream-base",
    poolId: "0x7f5964d8130d4f0c2ed9e7a4d6516bddc218ce95",
    labelA: "wstETH", labelB: "WETH",
    token0: WETH, token1: token("0xc1CBa3fCea344f92D9239c08C0568f6F2F0ee452", "wstETH", 18),
    listedFeeBps: 0.9, feePips: 50, tickSpacing: 1, tickCurrent: -2235,
    sqrtPriceX96: 70854716389428041317851272072n, hooks: ZERO, adaptiveFee: true,
  }),
  Object.freeze({
    venue: "uniswap-v3-base", geckoId: "uniswap-v3-base",
    poolId: "0xedaf6ca46fb852d4ab0a2e9449d267cf03213f05",
    labelA: "USDe", labelB: "USDC",
    token0: token("0x5d3a1Ff2b6BAb83b63cd9AD0787074081a52ef34", "USDe", 18), token1: USDC,
    listedFeeBps: 5, feePips: 500, tickSpacing: 10, tickCurrent: -276329,
    sqrtPriceX96: 79211794366958991820118n, hooks: ZERO, adaptiveFee: false,
  }),
  Object.freeze({
    venue: "uniswap-v3-base", geckoId: "uniswap-v3-base",
    poolId: "0xd56da2b74ba826f19015e6b7dd9dae1903e85da1",
    labelA: "USDT", labelB: "USDC",
    token0: USDC, token1: token("0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", "USDT", 6),
    listedFeeBps: 1, feePips: 100, tickSpacing: 1, tickCurrent: 13,
    sqrtPriceX96: 79280259603299377855928139820n, hooks: ZERO, adaptiveFee: false,
  }),
  Object.freeze({
    venue: "uniswap-v3-base", geckoId: "uniswap-v3-base",
    poolId: "0x720651de0fe574916fe9846004f3ad7f7e7d4ac4",
    labelA: "tBTC", labelB: "cbBTC",
    token0: token("0x236aa50979D5f3De3Bd1Eeb40E81137F22ab794b", "tBTC", 18), token1: CBBTC,
    listedFeeBps: 1, feePips: 100, tickSpacing: 1, tickCurrent: -230295,
    sqrtPriceX96: 791309844224757301778431n, hooks: ZERO, adaptiveFee: false,
  }),
  Object.freeze({
    venue: "uniswap-v3-base", geckoId: "uniswap-v3-base",
    poolId: "0xd960b78f53e8a346c577f2c7b3f0a2394e73afb9",
    labelA: "WBTC", labelB: "cbBTC",
    token0: WBTC, token1: CBBTC,
    listedFeeBps: 1, feePips: 100, tickSpacing: 1, tickCurrent: 4,
    sqrtPriceX96: 79245321480048001801101899790n, hooks: ZERO, adaptiveFee: false,
  }),
  Object.freeze({
    venue: "uniswap-v3-base", geckoId: "uniswap-v3-base",
    poolId: "0xc18f50d6a832f12f6dcaaeee8d0c87a65b96787e",
    labelA: "DAI", labelB: "USDC",
    token0: token("0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", "DAI", 18), token1: USDC,
    listedFeeBps: 1, feePips: 100, tickSpacing: 1, tickCurrent: -276337,
    sqrtPriceX96: 79179555034569760087977n, hooks: ZERO, adaptiveFee: false,
  }),
  Object.freeze({
    venue: "uniswap-v4-base", geckoId: "uniswap-v4-base",
    poolId: "0x119e84276578b845bee46a85be30924b7739c151dadaad4f42d6f5869f60a6a3",
    labelA: "WBTC", labelB: "cbBTC",
    token0: WBTC, token1: CBBTC,
    listedFeeBps: 3, feePips: 300, tickSpacing: 6, tickCurrent: 4,
    sqrtPriceX96: 79245812438005071627710794224n, hooks: ZERO, adaptiveFee: false,
  }),
]);

const byId = new Map(BASE_POOLS.map((pool) => [pool.poolId, pool]));

export function isV4Pool(pool: BasePool): boolean {
  return pool.venue === "uniswap-v4-base";
}

export function isAerodromePool(pool: BasePool): boolean {
  return pool.venue === "aerodrome-slipstream";
}

/** Hop venues are the two quotable Base venues. The comparison stays in the engine so app code does not branch on the id. */
export function isAerodromeHopVenue(venue: string): boolean {
  return venue === "aerodrome-slipstream";
}

export function basePoolsFor(venue: BaseVenueId): readonly BasePool[] {
  return BASE_POOLS.filter((pool) => pool.venue === venue);
}

export function basePoolById(poolId: string): BasePool | null {
  return byId.get(poolId.toLowerCase()) ?? null;
}

export function displayToken(pool: BasePool, side: "A" | "B"): BaseToken {
  const symbol = side === "A" ? pool.labelA : pool.labelB;
  if (pool.token0.symbol === symbol) return pool.token0;
  if (pool.token1.symbol === symbol) return pool.token1;
  return side === "A" ? pool.token0 : pool.token1;
}

/** Tick band centered on the pool price, both edges multiples of `tickSpacing`. */
export function tickBand(tickCurrent: number, tickSpacing: number, stepsEachSide: number): { tickLower: number; tickUpper: number } {
  const spacing = Math.max(1, tickSpacing);
  const center = Math.floor(tickCurrent / spacing) * spacing;
  const width = Math.max(1, stepsEachSide) * spacing;
  return { tickLower: center - width, tickUpper: center + width };
}

export const BASE_RANGE_PRESETS = Object.freeze([
  Object.freeze({ id: "micro" as const, steps: 1 }),
  Object.freeze({ id: "tight" as const, steps: 4 }),
  Object.freeze({ id: "standard" as const, steps: 10 }),
  Object.freeze({ id: "wide" as const, steps: 40 }),
]);

/** Platform fee on `swappedRaw` at the shared 10 bps rate. */
export function platformFeeRaw(swappedRaw: bigint): bigint {
  if (swappedRaw <= 0n) return 0n;
  return (swappedRaw * BigInt(BASE_SWAP_FEE_BPS)) / 10_000n;
}

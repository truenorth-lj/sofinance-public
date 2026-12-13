import "server-only";

import { encodeFunctionData, parseAbi, type Address } from "viem";
import {
  AERODROME_QUOTER, BASE_POOLS, isAerodromeHopVenue, isAerodromePool, isV4Pool, minimumOut, NATIVE_ETH, UNISWAP_V3_QUOTER_V2, WETH, USDC, type BasePool, type QuotedHop,
} from "@sofinance/engine/protocols/base-cl";
import { basePublicClient } from "./pool-state";

const V3_QUOTER = parseAbi([
  "function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);
const AERO_QUOTER = parseAbi([
  "function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, int24 tickSpacing, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);

type Edge = { tokenOut: Address; venue: QuotedHop["venue"]; feeOrSpacing: number };

const BRIDGE_FEES = [500, 3000];

/**
 * Quoted hops from `tokenIn` to `tokenOut` (one of the pool's tokens). At most two hops.
 * Hop 2 is quoted against hop 1's slippage floor, which is what the swap will spend.
 * Throws when nothing quotes.
 */
export async function quoteDepositHops(pool: BasePool, tokenIn: Address, amountIn: bigint, tokenOut: Address, slippageBps: number): Promise<QuotedHop[]> {
  const start = tokenIn === NATIVE_ETH ? WETH : tokenIn;
  const goal = tokenOut === NATIVE_ETH ? WETH : tokenOut;
  if (goal !== pool.token0.address && goal !== pool.token1.address) throw new Error("A swap quote is required");
  if (goal === start) return [];
  const direct = edges(start).filter((edge) => edge.tokenOut === goal);
  for (const edge of direct) {
    const amountOut = await quoteEdge(start, edge, amountIn);
    if (amountOut > 0n) return [{ tokenIn: start, tokenOut: edge.tokenOut, venue: edge.venue, feeOrSpacing: edge.feeOrSpacing, amountOut }];
  }
  for (const first of edges(start)) {
    if (first.tokenOut === goal || first.tokenOut === start) continue;
    const mid = await quoteEdge(start, first, amountIn);
    if (mid <= 0n) continue;
    const midMin = minimumOut(mid, slippageBps);
    for (const second of edges(first.tokenOut)) {
      if (second.tokenOut !== goal || second.tokenOut === start) continue;
      const amountOut = await quoteEdge(first.tokenOut, second, midMin);
      if (amountOut <= 0n) continue;
      return [
        { tokenIn: start, tokenOut: first.tokenOut, venue: first.venue, feeOrSpacing: first.feeOrSpacing, amountOut: mid },
        { tokenIn: first.tokenOut, tokenOut: second.tokenOut, venue: second.venue, feeOrSpacing: second.feeOrSpacing, amountOut },
      ];
    }
  }
  throw new Error("A swap quote is required");
}

function edges(token: Address): Edge[] {
  const out: Edge[] = [];
  for (const pool of BASE_POOLS) {
    const other = token === pool.token0.address ? pool.token1.address : token === pool.token1.address ? pool.token0.address : null;
    if (!other) continue;
    if (isV4Pool(pool)) continue;
    const aerodrome = isAerodromePool(pool);
    out.push({
      tokenOut: other,
      venue: aerodrome ? "aerodrome-slipstream" : "uniswap-v3-base",
      feeOrSpacing: aerodrome ? pool.tickSpacing : pool.feePips,
    });
  }
  if (token === WETH || token === USDC) {
    const other = token === WETH ? USDC : WETH;
    for (const fee of BRIDGE_FEES) out.push({ tokenOut: other, venue: "uniswap-v3-base", feeOrSpacing: fee });
  }
  return out;
}

async function quoteEdge(tokenIn: Address, edge: Edge, amountIn: bigint): Promise<bigint> {
  try {
    if (isAerodromeHopVenue(edge.venue)) {
      const data = encodeFunctionData({
        abi: AERO_QUOTER, functionName: "quoteExactInputSingle",
        args: [{ tokenIn, tokenOut: edge.tokenOut, amountIn, tickSpacing: edge.feeOrSpacing, sqrtPriceLimitX96: 0n }],
      });
      const raw = await basePublicClient().call({ to: AERODROME_QUOTER, data });
      return word(raw.data);
    }
    const data = encodeFunctionData({
      abi: V3_QUOTER, functionName: "quoteExactInputSingle",
      args: [{ tokenIn, tokenOut: edge.tokenOut, amountIn, fee: edge.feeOrSpacing, sqrtPriceLimitX96: 0n }],
    });
    const raw = await basePublicClient().call({ to: UNISWAP_V3_QUOTER_V2, data });
    return word(raw.data);
  } catch {
    return 0n;
  }
}

function word(data: `0x${string}` | undefined): bigint {
  if (!data || data.length < 66) return 0n;
  return BigInt(data.slice(0, 66));
}

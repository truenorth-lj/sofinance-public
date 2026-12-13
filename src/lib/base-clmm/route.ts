import "server-only";

import { encodeFunctionData, parseAbi, type Address } from "viem";
import {
  AERODROME_QUOTER, BASE_POOLS, isAerodromeHopVenue, isAerodromePool, isV4Pool, NATIVE_ETH, UNISWAP_V3_QUOTER_V2, WETH, USDC, type BasePool, type QuotedHop,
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

/** Quoted hops from `tokenIn` to one of the pool's tokens. At most two hops. Throws when nothing quotes. */
export async function quoteDepositHops(pool: BasePool, tokenIn: Address, amountIn: bigint): Promise<QuotedHop[]> {
  const start = tokenIn === NATIVE_ETH ? WETH : tokenIn;
  const goals = new Set([pool.token0.address, pool.token1.address]);
  if (goals.has(start)) return [];
  const direct = edges(start).filter((edge) => goals.has(edge.tokenOut));
  for (const edge of direct) {
    const amountOut = await quoteEdge(start, edge, amountIn);
    if (amountOut > 0n) return [{ tokenIn: start, tokenOut: edge.tokenOut, venue: edge.venue, feeOrSpacing: edge.feeOrSpacing, amountOut }];
  }
  for (const first of edges(start)) {
    if (goals.has(first.tokenOut)) continue;
    const mid = await quoteEdge(start, first, amountIn);
    if (mid <= 0n) continue;
    for (const second of edges(first.tokenOut)) {
      if (!goals.has(second.tokenOut) || second.tokenOut === start) continue;
      const amountOut = await quoteEdge(first.tokenOut, second, mid);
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

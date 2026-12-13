import {
  encodeAbiParameters, encodeFunctionData, getAddress, parseAbi, toHex, type Address, type Hex,
} from "viem";
import { POSITION_MANAGER_ABI, UR_PARAMS, V4_ACTION } from "../uniswap-v4/open-abi";
import {
  AERODROME_POSITION_MANAGER, AERODROME_SWAP_ROUTER, BASE_CHAIN_ID, NATIVE_ETH, PERMIT2,
  UNISWAP_V3_POSITION_MANAGER, UNISWAP_V3_SWAP_ROUTER, UNISWAP_V4_POSITION_MANAGER, WETH,
} from "./addresses";
import { platformFeeRaw, type BasePool } from "./catalog";
import { swappedLegRaw } from "./fee";

export type EvmCall = { to: Address; data: Hex; value: string; label: string };

export type DepositPlan = {
  feeBaseRaw: bigint;
  platformFeeRaw: bigint;
  calls: EvmCall[];
};

const ERC20 = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);
const PERMIT2_ABI = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);
const WETH_ABI = parseAbi(["function deposit() payable"]);
const V3_NPM = parseAbi([
  "function mint((address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint128 liquidity, uint256 amount0, uint256 amount1)",
  "function multicall(bytes[] data) payable returns (bytes[] results)",
  "function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint256 amount0, uint256 amount1)",
  "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) payable returns (uint256 amount0, uint256 amount1)",
  "function burn(uint256 tokenId) payable",
]);
const AERO_NPM = parseAbi([
  "function mint((address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
]);
const V3_ROUTER = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
]);
const AERO_ROUTER = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, int24 tickSpacing, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
]);

const UINT128_MAX = (1n << 128n) - 1n;
const DEADLINE_SECONDS = 20 * 60;

export type DepositArgs = {
  pool: BasePool;
  owner: Address;
  token: string;
  amountRaw: bigint;
  tickLower: number;
  tickUpper: number;
  /** Set when adding to a position that already exists. */
  tokenId?: bigint;
  /** v4 mint liquidity. Ignored for v3 and Slipstream, which mint from token amounts. */
  liquidity?: bigint;
  feeRecipient: Address | null;
  nowSeconds: number;
  /** Minimum output of a swap into a pool token. Required when the input is not already a pool token. */
  swapOutMinimum?: bigint;
  /** Pool token the swap buys. Defaults to token0. */
  swapTokenOut?: Address;
};

export function planDeposit(args: DepositArgs): DepositPlan {
  const pool = args.pool;
  const amount = args.amountRaw;
  if (amount <= 0n) throw new Error("Amount must be greater than zero");
  const token = getAddress(args.token);
  const feeBase = swappedLegRaw({ token, amountRaw: amount, pool, tickLower: args.tickLower, tickUpper: args.tickUpper });
  const fee = platformFeeRaw(feeBase);
  if (fee > 0n && !args.feeRecipient) throw new Error("Fee wallet is not configured");
  const calls: EvmCall[] = [];
  const asToken = token === NATIVE_ETH ? WETH : token;
  if (token === NATIVE_ETH) {
    calls.push({
      to: WETH, value: amount.toString(),
      data: encodeFunctionData({ abi: WETH_ABI, functionName: "deposit" }),
      label: "Wrap ETH",
    });
  }
  if (fee > 0n && args.feeRecipient) {
    calls.push({
      to: asToken, value: "0",
      data: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [args.feeRecipient, fee] }),
      label: "Platform fee on the swapped part",
    });
  }
  const side = poolSide(asToken, pool);
  const only0 = args.tickUpper <= pool.tickCurrent;
  const only1 = args.tickLower >= pool.tickCurrent;
  const spender = positionManager(pool);
  const expiration = args.nowSeconds + DEADLINE_SECONDS;
  if (side !== null && !only0 && !only1) {
    const swapped = amount / 2n;
    const stay = amount - swapped;
    const swapIn = swapped - fee;
    const other = side === 0 ? pool.token1.address : pool.token0.address;
    const minOut = swapIn > 0n ? minOutFromTick(pool, side, swapIn) : 0n;
    if (swapIn > 0n) {
      calls.push(tokenApprove(asToken, swapRouter(pool), swapIn, "Approve the swap"));
      calls.push(swapCall(pool, asToken, other, swapIn, minOut, args.owner, args.nowSeconds));
    }
    const amounts = side === 0 ? { amount0: stay, amount1: minOut } : { amount0: minOut, amount1: stay };
    if (stay > 0n) allowPositionManager(calls, asToken, spender, stay, expiration);
    if (minOut > 0n) allowPositionManager(calls, other, spender, minOut, expiration);
    calls.push(args.tokenId === undefined
      ? mintCall(args, amounts, expiration)
      : increaseCall(pool, args.owner, args.tokenId, amounts, expiration));
    return { feeBaseRaw: feeBase, platformFeeRaw: fee, calls };
  }
  const remainder = amount - fee;
  let depositToken = asToken;
  let depositAmount = remainder;
  if (side === null) {
    const out = args.swapTokenOut ?? pool.token0.address;
    const minOut = args.swapOutMinimum ?? 0n;
    const swapIn = remainder;
    calls.push(tokenApprove(asToken, swapRouter(pool), swapIn, "Approve the swap"));
    calls.push(swapCall(pool, asToken, out, swapIn, minOut, args.owner, args.nowSeconds));
    depositToken = out;
    depositAmount = minOut > 0n ? minOut : remainder;
  }
  const amounts = desiredAmounts(pool, depositToken, depositAmount, args.tickLower, args.tickUpper);
  allowPositionManager(calls, depositToken, spender, depositAmount, expiration);
  calls.push(args.tokenId === undefined
    ? mintCall(args, amounts, expiration)
    : increaseCall(pool, args.owner, args.tokenId, amounts, expiration));
  return { feeBaseRaw: feeBase, platformFeeRaw: fee, calls };
}

export function planCollect(input: {
  pool: BasePool; owner: Address; tokenId: bigint; nowSeconds: number;
}): EvmCall[] {
  return [npmCall(input.pool, "Collect fees", collectData(input.tokenId, input.owner))];
}

export function planWithdraw(input: {
  pool: BasePool; owner: Address; tokenId: bigint; liquidity: bigint; full: boolean; nowSeconds: number;
}): EvmCall[] {
  if (input.pool.venue === "uniswap-v4-base") return [v4Withdraw(input)];
  const deadline = BigInt(input.nowSeconds + DEADLINE_SECONDS);
  const decrease = encodeFunctionData({
    abi: V3_NPM, functionName: "decreaseLiquidity",
    args: [{ tokenId: input.tokenId, liquidity: input.liquidity, amount0Min: 0n, amount1Min: 0n, deadline }],
  });
  const collect = collectData(input.tokenId, input.owner);
  const calls = input.full
    ? [decrease, collect, encodeFunctionData({ abi: V3_NPM, functionName: "burn", args: [input.tokenId] })]
    : [decrease, collect];
  const data = encodeFunctionData({ abi: V3_NPM, functionName: "multicall", args: [calls] });
  return [{ to: positionManager(input.pool), data, value: "0", label: input.full ? "Close the position" : "Remove liquidity" }];
}

export function planCompound(input: {
  pool: BasePool; owner: Address; tokenId: bigint; amount0: bigint; amount1: bigint; nowSeconds: number;
}): EvmCall[] {
  const deadline = BigInt(input.nowSeconds + DEADLINE_SECONDS);
  if (input.pool.venue === "uniswap-v4-base") {
    return [v4Increase(input.pool, input.owner, input.tokenId, input.amount0, input.amount1, input.nowSeconds)];
  }
  const data = encodeFunctionData({
    abi: V3_NPM, functionName: "increaseLiquidity",
    args: [{
      tokenId: input.tokenId, amount0Desired: input.amount0, amount1Desired: input.amount1,
      amount0Min: 0n, amount1Min: 0n, deadline,
    }],
  });
  return [{ to: positionManager(input.pool), data, value: "0", label: "Compound fees into the position" }];
}

function collectData(tokenId: bigint, owner: Address): Hex {
  return encodeFunctionData({
    abi: V3_NPM, functionName: "collect",
    args: [{ tokenId, recipient: owner, amount0Max: UINT128_MAX, amount1Max: UINT128_MAX }],
  });
}

function npmCall(pool: BasePool, label: string, data: Hex): EvmCall {
  return { to: positionManager(pool), data, value: "0", label };
}

function positionManager(pool: BasePool): Address {
  if (pool.venue === "aerodrome-slipstream") return AERODROME_POSITION_MANAGER;
  if (pool.venue === "uniswap-v4-base") return UNISWAP_V4_POSITION_MANAGER;
  return UNISWAP_V3_POSITION_MANAGER;
}

function poolSide(token: Address, pool: BasePool): 0 | 1 | null {
  if (token === pool.token0.address) return 0;
  if (token === pool.token1.address) return 1;
  return null;
}

function desiredAmounts(pool: BasePool, token: Address, amount: bigint, tickLower: number, tickUpper: number): { amount0: bigint; amount1: bigint } {
  const only0 = tickUpper <= pool.tickCurrent;
  const only1 = tickLower >= pool.tickCurrent;
  const side = poolSide(token, pool);
  if (only0) return { amount0: side === 0 ? amount : 0n, amount1: 0n };
  if (only1) return { amount0: 0n, amount1: side === 1 ? amount : 0n };
  if (side === 0) return { amount0: amount, amount1: 0n };
  if (side === 1) return { amount0: 0n, amount1: amount };
  return { amount0: amount / 2n, amount1: amount - amount / 2n };
}

function mintCall(args: DepositArgs, amounts: { amount0: bigint; amount1: bigint }, deadlineSeconds: number): EvmCall {
  const pool = args.pool;
  const deadline = BigInt(deadlineSeconds);
  if (pool.venue === "uniswap-v4-base") {
    const liquidity = args.liquidity && args.liquidity > 0n ? args.liquidity : (amounts.amount0 + amounts.amount1);
    const mint = encodeAbiParameters(UR_PARAMS.mintPosition, [{
      currency0: pool.token0.address, currency1: pool.token1.address, fee: pool.feePips,
      tickSpacing: pool.tickSpacing, hooks: pool.hooks,
    }, args.tickLower, args.tickUpper, liquidity, cap128(amounts.amount0), cap128(amounts.amount1), args.owner, "0x"]);
    const settle = encodeAbiParameters([{ type: "address" }, { type: "address" }], [pool.token0.address, pool.token1.address]);
    const packed = encodeAbiParameters(UR_PARAMS.posmUnlockData, [
      toHex(Uint8Array.from([V4_ACTION.MINT_POSITION, V4_ACTION.SETTLE_PAIR])),
      [mint, settle],
    ]);
    const data = encodeFunctionData({
      abi: POSITION_MANAGER_ABI, functionName: "modifyLiquidities", args: [packed, deadline],
    });
    return { to: UNISWAP_V4_POSITION_MANAGER, data, value: "0", label: "Open the position" };
  }
  if (pool.venue === "aerodrome-slipstream") {
    const data = encodeFunctionData({
      abi: AERO_NPM, functionName: "mint",
      args: [{
        token0: pool.token0.address, token1: pool.token1.address, tickSpacing: pool.tickSpacing,
        tickLower: args.tickLower, tickUpper: args.tickUpper,
        amount0Desired: amounts.amount0, amount1Desired: amounts.amount1,
        amount0Min: 0n, amount1Min: 0n, recipient: args.owner, deadline,
      }],
    });
    return { to: AERODROME_POSITION_MANAGER, data, value: "0", label: "Open the position" };
  }
  const data = encodeFunctionData({
    abi: V3_NPM, functionName: "mint",
    args: [{
      token0: pool.token0.address, token1: pool.token1.address, fee: pool.feePips,
      tickLower: args.tickLower, tickUpper: args.tickUpper,
      amount0Desired: amounts.amount0, amount1Desired: amounts.amount1,
      amount0Min: 0n, amount1Min: 0n, recipient: args.owner, deadline,
    }],
  });
  return { to: UNISWAP_V3_POSITION_MANAGER, data, value: "0", label: "Open the position" };
}

function increaseCall(pool: BasePool, owner: Address, tokenId: bigint, amounts: { amount0: bigint; amount1: bigint }, deadlineSeconds: number): EvmCall {
  if (pool.venue === "uniswap-v4-base") {
    return v4Increase(pool, owner, tokenId, amounts.amount0, amounts.amount1, deadlineSeconds - DEADLINE_SECONDS);
  }
  const data = encodeFunctionData({
    abi: V3_NPM, functionName: "increaseLiquidity",
    args: [{
      tokenId, amount0Desired: amounts.amount0, amount1Desired: amounts.amount1,
      amount0Min: 0n, amount1Min: 0n, deadline: BigInt(deadlineSeconds),
    }],
  });
  return { to: positionManager(pool), data, value: "0", label: "Add to the position" };
}

const INCREASE_LIQUIDITY = 0x00;

function v4Increase(pool: BasePool, owner: Address, tokenId: bigint, amount0: bigint, amount1: bigint, nowSeconds: number): EvmCall {
  const liquidity = amount0 + amount1 > 0n ? amount0 + amount1 : 1n;
  const increase = encodeAbiParameters(
    [{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }],
    [tokenId, liquidity, cap128(amount0), cap128(amount1), "0x"],
  );
  const settle = encodeAbiParameters([{ type: "address" }, { type: "address" }], [pool.token0.address, pool.token1.address]);
  void owner;
  const packed = encodeAbiParameters(UR_PARAMS.posmUnlockData, [
    toHex(Uint8Array.from([INCREASE_LIQUIDITY, V4_ACTION.SETTLE_PAIR])),
    [increase, settle],
  ]);
  const data = encodeFunctionData({
    abi: POSITION_MANAGER_ABI, functionName: "modifyLiquidities",
    args: [packed, BigInt(nowSeconds + DEADLINE_SECONDS)],
  });
  return { to: UNISWAP_V4_POSITION_MANAGER, data, value: "0", label: "Add to the position" };
}

function v4Withdraw(input: { pool: BasePool; owner: Address; tokenId: bigint; liquidity: bigint; full: boolean; nowSeconds: number }): EvmCall {
  const actions = input.full
    ? [V4_ACTION.DECREASE_LIQUIDITY, V4_ACTION.BURN_POSITION, V4_ACTION.TAKE_PAIR]
    : [V4_ACTION.DECREASE_LIQUIDITY, V4_ACTION.TAKE_PAIR];
  const params: Hex[] = [
    encodeAbiParameters(UR_PARAMS.decreaseLiquidity, [input.tokenId, input.liquidity, 0n, 0n, "0x"]),
  ];
  if (input.full) params.push(encodeAbiParameters(UR_PARAMS.burnPosition, [input.tokenId, 0n, 0n, "0x"]));
  params.push(encodeAbiParameters(UR_PARAMS.takePair, [input.pool.token0.address, input.pool.token1.address, input.owner]));
  const packed = encodeAbiParameters(UR_PARAMS.posmUnlockData, [toHex(Uint8Array.from(actions)), params]);
  const data = encodeFunctionData({
    abi: POSITION_MANAGER_ABI, functionName: "modifyLiquidities",
    args: [packed, BigInt(input.nowSeconds + DEADLINE_SECONDS)],
  });
  return { to: UNISWAP_V4_POSITION_MANAGER, data, value: "0", label: input.full ? "Close the position" : "Remove liquidity" };
}

function swapRouter(pool: BasePool): Address {
  return pool.venue === "aerodrome-slipstream" ? AERODROME_SWAP_ROUTER : UNISWAP_V3_SWAP_ROUTER;
}

function tokenApprove(token: Address, spender: Address, amount: bigint, label: string): EvmCall {
  return {
    to: token, value: "0",
    data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [spender, amount] }),
    label,
  };
}

function allowPositionManager(calls: EvmCall[], token: Address, spender: Address, amount: bigint, expiration: number): void {
  calls.push(tokenApprove(token, PERMIT2, amount, "Approve Permit2"));
  calls.push({
    to: PERMIT2, value: "0",
    data: encodeFunctionData({
      abi: PERMIT2_ABI, functionName: "approve",
      args: [token, spender, amount, expiration],
    }),
    label: "Allow the position manager",
  });
}

/** Minimum tokens bought when half of an in-range deposit is swapped. 5% under the pool tick. */
function minOutFromTick(pool: BasePool, side: 0 | 1, amountIn: bigint): bigint {
  if (amountIn <= 0n) return 0n;
  const price = Math.pow(1.0001, pool.tickCurrent);
  const raw = side === 0 ? Number(amountIn) * price : Number(amountIn) / price;
  const afterFee = raw * (1_000_000 - pool.feePips) / 1_000_000;
  const slipped = Math.floor(afterFee * 0.95);
  return BigInt(Math.max(1, slipped));
}

function swapCall(pool: BasePool, tokenIn: Address, tokenOut: Address, amountIn: bigint, amountOutMinimum: bigint, recipient: Address, nowSeconds: number): EvmCall {
  if (pool.venue === "aerodrome-slipstream") {
    const data = encodeFunctionData({
      abi: AERO_ROUTER, functionName: "exactInputSingle",
      args: [{
        tokenIn, tokenOut, tickSpacing: pool.tickSpacing, recipient,
        deadline: BigInt(nowSeconds + DEADLINE_SECONDS), amountIn, amountOutMinimum, sqrtPriceLimitX96: 0n,
      }],
    });
    return { to: AERODROME_SWAP_ROUTER, data, value: "0", label: "Swap into the pool token" };
  }
  const data = encodeFunctionData({
    abi: V3_ROUTER, functionName: "exactInputSingle",
    args: [{
      tokenIn, tokenOut, fee: pool.venue === "uniswap-v3-base" ? pool.feePips : 100,
      recipient, amountIn, amountOutMinimum, sqrtPriceLimitX96: 0n,
    }],
  });
  return { to: UNISWAP_V3_SWAP_ROUTER, data, value: "0", label: "Swap into the pool token" };
}

function cap128(amount: bigint): bigint {
  return amount > UINT128_MAX ? UINT128_MAX : amount;
}

export const BASE_CALL_CHAIN_ID = BASE_CHAIN_ID;

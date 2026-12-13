import {
  decodeAbiParameters, encodeAbiParameters, encodeFunctionData, getAddress, parseAbi, toHex, type Address, type Hex,
} from "viem";
import { POSITION_MANAGER_ABI, UR_PARAMS, V4_ACTION } from "../uniswap-v4/open-abi";
import { amountsForLiquidityFloor } from "../uniswap-v4/position-value";
import { sqrtPriceAtTick } from "../uniswap-v4/tick-math";
import {
  AERODROME_POSITION_MANAGER, AERODROME_SWAP_ROUTER, BASE_CHAIN_ID, NATIVE_ETH, PERMIT2,
  UNISWAP_V3_POSITION_MANAGER, UNISWAP_V3_SWAP_ROUTER, UNISWAP_V4_POSITION_MANAGER, WETH,
} from "./addresses";
import { platformFeeRaw, type BasePool } from "./catalog";
import { swappedLegRaw } from "./fee";
import { liquidityForAmounts, minimumOut } from "./liquidity";

export type EvmCall = { to: Address; data: Hex; value: string; label: string };

export type DepositPlan = {
  feeBaseRaw: bigint;
  platformFeeRaw: bigint;
  calls: EvmCall[];
};

/** One quoted hop. `amountOut` is the quoter's output for this hop's input, in the output token's units. */
export type QuotedHop = {
  tokenIn: Address;
  tokenOut: Address;
  venue: "uniswap-v3-base" | "aerodrome-slipstream";
  /** Uniswap v3 fee pips, or Slipstream tick spacing. */
  feeOrSpacing: number;
  amountOut: bigint;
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
/** Slipstream NonfungiblePositionManager mint. The 12th field is `sqrtPriceX96` (0 on a pool that already exists). */
const AERO_NPM = parseAbi([
  "function mint((address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline, uint160 sqrtPriceX96) params) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)",
]);
const V3_ROUTER = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
]);
const AERO_ROUTER = parseAbi([
  "function exactInputSingle((address tokenIn, address tokenOut, int24 tickSpacing, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
]);

const UINT128_MAX = (1n << 128n) - 1n;
const DEADLINE_SECONDS = 20 * 60;
const INCREASE_LIQUIDITY = 0x00;
const Q192 = 1n << 192n;

export type DepositArgs = {
  pool: BasePool;
  owner: Address;
  token: string;
  amountRaw: bigint;
  tickLower: number;
  tickUpper: number;
  /** Live pool tick. Defaults to the catalog observation used by offline tests. */
  tickCurrent?: number;
  sqrtPriceX96: bigint;
  slippageBps: number;
  /** Set when adding to a position that already exists. */
  tokenId?: bigint;
  feeRecipient: Address | null;
  nowSeconds: number;
  /**
   * Quoted route when the input is not a pool token. Required for that deposit.
   * Each hop's `amountOut` is in the hop's output token. The last hop buys a pool token.
   */
  hops?: readonly QuotedHop[];
};

export function planDeposit(args: DepositArgs): DepositPlan {
  const pool = args.pool;
  const amount = args.amountRaw;
  if (amount <= 0n) throw new Error("Amount must be greater than zero");
  const token = getAddress(args.token);
  const tickCurrent = args.tickCurrent ?? pool.tickCurrent;
  const sqrtPriceX96 = args.sqrtPriceX96;
  const asToken = token === NATIVE_ETH ? WETH : token;
  const side = poolSide(asToken, pool);
  const only0 = tickCurrent < args.tickLower;
  const only1 = tickCurrent >= args.tickUpper;
  const inside = side !== null && !only0 && !only1;
  const wrongSide = (only0 && side === 1) || (only1 && side === 0);
  const needsSwap = side === null || inside || wrongSide;
  const feeBase = needsSwap
    ? swappedLegRaw({ token: asToken, amountRaw: amount, pool, tickLower: args.tickLower, tickUpper: args.tickUpper })
    : 0n;
  const fee = platformFeeRaw(feeBase);
  if (fee > 0n && !args.feeRecipient) throw new Error("Fee wallet is not configured");
  const calls: EvmCall[] = [];
  if (token === NATIVE_ETH) {
    calls.push({
      to: WETH, value: amount.toString(),
      data: encodeFunctionData({ abi: WETH_ABI, functionName: "deposit" }),
      label: "Wrap ETH",
    });
  }
  const spender = positionManager(pool);
  const expiration = args.nowSeconds + DEADLINE_SECONDS;
  if (!needsSwap) {
    const amounts = withMins(desiredAmounts(pool, asToken, amount, tickCurrent), null, args.slippageBps);
    allowPositionManager(calls, pool, asToken, spender, amount, expiration);
    calls.push(mintOrIncrease(args, amounts, sqrtPriceX96, expiration));
    return { feeBaseRaw: 0n, platformFeeRaw: 0n, calls };
  }
  const swapIn = amount - fee;
  if (swapIn <= 0n) throw new Error("The amount is too small to swap");
  if (side === null) {
    const hops = args.hops ?? [];
    if (!hops.length || hops[0]!.tokenIn !== asToken) throw new Error("A swap quote is required");
    const last = hops[hops.length - 1]!;
    if (poolSide(last.tokenOut, pool) === null) throw new Error("The swap must buy one of this pool's tokens");
    pushSwap(calls, hops, swapIn, args.slippageBps, args.owner, args.nowSeconds);
    pushFee(calls, asToken, fee, args.feeRecipient);
    const bought = minimumOut(last.amountOut, args.slippageBps);
    const amounts = withMins(desiredAmounts(pool, last.tokenOut, bought, tickCurrent), bought);
    allowPositionManager(calls, pool, last.tokenOut, spender, bought, expiration);
    calls.push(mintOrIncrease(args, amounts, sqrtPriceX96, expiration));
    return { feeBaseRaw: feeBase, platformFeeRaw: fee, calls };
  }
  const other = side === 0 ? pool.token1.address : pool.token0.address;
  const swapped = inside ? amount / 2n : amount;
  const hopIn = swapped - (inside ? fee : fee);
  const stay = amount - swapped;
  const quoted = quoteSamePool(hopIn, sqrtPriceX96, side === 0, pool.feePips);
  const minOut = minimumOut(quoted, args.slippageBps);
  calls.push(tokenApprove(asToken, swapRouter(pool), hopIn, "Approve the swap"));
  calls.push(swapCall(pool, asToken, other, hopIn, minOut, args.owner, args.nowSeconds));
  pushFee(calls, asToken, fee, args.feeRecipient);
  const bought = minOut;
  const amounts = side === 0
    ? { amount0: stay, amount1: bought, amount0Min: minimumOut(stay, args.slippageBps), amount1Min: bought }
    : { amount0: bought, amount1: stay, amount0Min: bought, amount1Min: minimumOut(stay, args.slippageBps) };
  if (stay > 0n) allowPositionManager(calls, pool, asToken, spender, stay, expiration);
  allowPositionManager(calls, pool, other, spender, bought, expiration);
  calls.push(mintOrIncrease(args, amounts, sqrtPriceX96, expiration));
  return { feeBaseRaw: feeBase, platformFeeRaw: fee, calls };
}

export function planCollect(input: {
  pool: BasePool; owner: Address; tokenId: bigint; nowSeconds: number;
}): EvmCall[] {
  if (input.pool.venue === "uniswap-v4-base") return [v4Collect(input)];
  return [npmCall(input.pool, "Collect fees", collectData(input.tokenId, input.owner))];
}

export function planWithdraw(input: {
  pool: BasePool; owner: Address; tokenId: bigint; liquidity: bigint; full: boolean;
  tickLower: number; tickUpper: number; sqrtPriceX96: bigint; slippageBps: number; nowSeconds: number;
}): EvmCall[] {
  const mins = liquidityMins(input.liquidity, input.sqrtPriceX96, input.tickLower, input.tickUpper, input.slippageBps);
  if (input.pool.venue === "uniswap-v4-base") return [v4Withdraw({ ...input, ...mins })];
  const deadline = BigInt(input.nowSeconds + DEADLINE_SECONDS);
  const decrease = encodeFunctionData({
    abi: V3_NPM, functionName: "decreaseLiquidity",
    args: [{ tokenId: input.tokenId, liquidity: input.liquidity, amount0Min: mins.amount0Min, amount1Min: mins.amount1Min, deadline }],
  });
  const collect = collectData(input.tokenId, input.owner);
  const calls = input.full
    ? [decrease, collect, encodeFunctionData({ abi: V3_NPM, functionName: "burn", args: [input.tokenId] })]
    : [decrease, collect];
  const data = encodeFunctionData({ abi: V3_NPM, functionName: "multicall", args: [calls] });
  return [{ to: positionManager(input.pool), data, value: "0", label: input.full ? "Close the position" : "Remove liquidity" }];
}

export function planCompound(input: {
  pool: BasePool; owner: Address; tokenId: bigint;
  amount0: bigint; amount1: bigint;
  tickLower: number; tickUpper: number; sqrtPriceX96: bigint; slippageBps: number; nowSeconds: number;
}): EvmCall[] {
  if (input.amount0 <= 0n && input.amount1 <= 0n) throw new Error("This position has no fees to compound");
  if (input.pool.venue === "uniswap-v4-base") return [v4Compound(input)];
  const calls: EvmCall[] = [npmCall(input.pool, "Collect fees", collectData(input.tokenId, input.owner))];
  const spender = positionManager(input.pool);
  if (input.amount0 > 0n) calls.push(tokenApprove(input.pool.token0.address, spender, input.amount0, "Approve the position manager"));
  if (input.amount1 > 0n) calls.push(tokenApprove(input.pool.token1.address, spender, input.amount1, "Approve the position manager"));
  const deadline = input.nowSeconds + DEADLINE_SECONDS;
  calls.push(increaseCall(input.pool, input.tokenId, withMins({ amount0: input.amount0, amount1: input.amount1 }, null, input.slippageBps), input.sqrtPriceX96, input.tickLower, input.tickUpper, deadline));
  return calls;
}

/** Actions packed inside a v4 `modifyLiquidities` call, for tests. */
export function v4Actions(data: Hex): Hex {
  const decoded = decodeAbiParameters(UR_PARAMS.posmUnlockData, decodeModify(data));
  return decoded[0];
}

function decodeModify(data: Hex): Hex {
  const selector = data.slice(0, 10);
  const expected = encodeFunctionData({
    abi: POSITION_MANAGER_ABI, functionName: "modifyLiquidities", args: ["0x", 0n],
  }).slice(0, 10);
  if (selector !== expected) throw new Error("Not a v4 modifyLiquidities call");
  const [unlock] = decodeAbiParameters([{ type: "bytes" }, { type: "uint256" }], `0x${data.slice(10)}` as Hex);
  return unlock;
}

function v4Collect(input: { pool: BasePool; owner: Address; tokenId: bigint; nowSeconds: number }): EvmCall {
  const decrease = encodeAbiParameters(UR_PARAMS.decreaseLiquidity, [input.tokenId, 0n, 0n, 0n, "0x"]);
  const take = encodeAbiParameters(UR_PARAMS.takePair, [input.pool.token0.address, input.pool.token1.address, input.owner]);
  return modify(input.pool, input.nowSeconds, [V4_ACTION.DECREASE_LIQUIDITY, V4_ACTION.TAKE_PAIR], [decrease, take], "Collect fees");
}

function v4Compound(input: {
  pool: BasePool; tokenId: bigint; amount0: bigint; amount1: bigint;
  tickLower: number; tickUpper: number; sqrtPriceX96: bigint; slippageBps: number; nowSeconds: number;
}): EvmCall {
  const liquidity = liquidityForAmounts({
    sqrtPriceX96: input.sqrtPriceX96, tickLower: input.tickLower, tickUpper: input.tickUpper,
    amount0: input.amount0, amount1: input.amount1,
  });
  if (liquidity <= 0n) throw new Error("The collected fees do not add liquidity");
  const decrease = encodeAbiParameters(UR_PARAMS.decreaseLiquidity, [input.tokenId, 0n, 0n, 0n, "0x"]);
  const increase = encodeAbiParameters(
    [{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }],
    [input.tokenId, liquidity, cap128(input.amount0), cap128(input.amount1), "0x"],
  );
  const settle = encodeAbiParameters([{ type: "address" }, { type: "address" }], [input.pool.token0.address, input.pool.token1.address]);
  return modify(input.pool, input.nowSeconds, [V4_ACTION.DECREASE_LIQUIDITY, INCREASE_LIQUIDITY, V4_ACTION.SETTLE_PAIR], [decrease, increase, settle], "Compound fees into the position");
}

function v4Withdraw(input: {
  pool: BasePool; owner: Address; tokenId: bigint; liquidity: bigint; full: boolean;
  amount0Min: bigint; amount1Min: bigint; nowSeconds: number;
}): EvmCall {
  const actions = input.full
    ? [V4_ACTION.DECREASE_LIQUIDITY, V4_ACTION.BURN_POSITION, V4_ACTION.TAKE_PAIR]
    : [V4_ACTION.DECREASE_LIQUIDITY, V4_ACTION.TAKE_PAIR];
  const params: Hex[] = [
    encodeAbiParameters(UR_PARAMS.decreaseLiquidity, [input.tokenId, input.liquidity, cap128(input.amount0Min), cap128(input.amount1Min), "0x"]),
  ];
  if (input.full) params.push(encodeAbiParameters(UR_PARAMS.burnPosition, [input.tokenId, cap128(input.amount0Min), cap128(input.amount1Min), "0x"]));
  params.push(encodeAbiParameters(UR_PARAMS.takePair, [input.pool.token0.address, input.pool.token1.address, input.owner]));
  return modify(input.pool, input.nowSeconds, actions, params, input.full ? "Close the position" : "Remove liquidity");
}

function modify(pool: BasePool, nowSeconds: number, actions: number[], params: Hex[], label: string): EvmCall {
  const packed = encodeAbiParameters(UR_PARAMS.posmUnlockData, [toHex(Uint8Array.from(actions)), params]);
  const data = encodeFunctionData({
    abi: POSITION_MANAGER_ABI, functionName: "modifyLiquidities",
    args: [packed, BigInt(nowSeconds + DEADLINE_SECONDS)],
  });
  return { to: positionManager(pool), data, value: "0", label };
}

function pushFee(calls: EvmCall[], token: Address, fee: bigint, recipient: Address | null): void {
  if (fee <= 0n || !recipient) return;
  calls.push({
    to: token, value: "0",
    data: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [recipient, fee] }),
    label: "Platform fee on the swapped part",
  });
}

function pushSwap(calls: EvmCall[], hops: readonly QuotedHop[], firstIn: bigint, slippageBps: number, recipient: Address, nowSeconds: number): void {
  let amountIn = firstIn;
  hops.forEach((hop, index) => {
    const minOut = minimumOut(hop.amountOut, slippageBps);
    const router = hop.venue === "aerodrome-slipstream" ? AERODROME_SWAP_ROUTER : UNISWAP_V3_SWAP_ROUTER;
    calls.push(tokenApprove(hop.tokenIn, router, amountIn, index === 0 ? "Approve the swap" : "Approve the next hop"));
    if (hop.venue === "aerodrome-slipstream") {
      const data = encodeFunctionData({
        abi: AERO_ROUTER, functionName: "exactInputSingle",
        args: [{
          tokenIn: hop.tokenIn, tokenOut: hop.tokenOut, tickSpacing: hop.feeOrSpacing, recipient,
          deadline: BigInt(nowSeconds + DEADLINE_SECONDS), amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n,
        }],
      });
      calls.push({ to: AERODROME_SWAP_ROUTER, data, value: "0", label: "Swap into the pool token" });
    } else {
      const data = encodeFunctionData({
        abi: V3_ROUTER, functionName: "exactInputSingle",
        args: [{
          tokenIn: hop.tokenIn, tokenOut: hop.tokenOut, fee: hop.feeOrSpacing, recipient,
          amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n,
        }],
      });
      calls.push({ to: UNISWAP_V3_SWAP_ROUTER, data, value: "0", label: "Swap into the pool token" });
    }
    amountIn = hop.amountOut;
  });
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

export function positionManager(pool: BasePool): Address {
  if (pool.venue === "aerodrome-slipstream") return AERODROME_POSITION_MANAGER;
  if (pool.venue === "uniswap-v4-base") return UNISWAP_V4_POSITION_MANAGER;
  return UNISWAP_V3_POSITION_MANAGER;
}

function poolSide(token: Address, pool: BasePool): 0 | 1 | null {
  if (token === pool.token0.address) return 0;
  if (token === pool.token1.address) return 1;
  return null;
}

type Amounts = { amount0: bigint; amount1: bigint; amount0Min: bigint; amount1Min: bigint };

function desiredAmounts(pool: BasePool, token: Address, amount: bigint, tickCurrent: number): { amount0: bigint; amount1: bigint } {
  const side = poolSide(token, pool);
  if (side === 0) return { amount0: amount, amount1: 0n };
  if (side === 1) return { amount0: 0n, amount1: amount };
  void pool;
  void tickCurrent;
  throw new Error("The deposit token is not a pool token");
}

/** `locked` is an output that slippage was already applied to. Otherwise both sides take `slippageBps`. */
function withMins(amounts: { amount0: bigint; amount1: bigint }, locked: bigint | null, slippageBps = 0): Amounts {
  if (locked !== null) {
    return {
      ...amounts,
      amount0Min: amounts.amount0 === locked ? locked : minimumOut(amounts.amount0, slippageBps),
      amount1Min: amounts.amount1 === locked ? locked : minimumOut(amounts.amount1, slippageBps),
    };
  }
  return {
    ...amounts,
    amount0Min: minimumOut(amounts.amount0, slippageBps),
    amount1Min: minimumOut(amounts.amount1, slippageBps),
  };
}

function mintOrIncrease(args: DepositArgs, amounts: Amounts, sqrtPriceX96: bigint, deadlineSeconds: number): EvmCall {
  if (args.tokenId !== undefined) {
    return increaseCall(args.pool, args.tokenId, amounts, sqrtPriceX96, args.tickLower, args.tickUpper, deadlineSeconds);
  }
  return mintCall(args, amounts, sqrtPriceX96, deadlineSeconds);
}

function mintCall(args: DepositArgs, amounts: Amounts, sqrtPriceX96: bigint, deadlineSeconds: number): EvmCall {
  const pool = args.pool;
  const deadline = BigInt(deadlineSeconds);
  const { amount0Min, amount1Min } = amounts;
  if (pool.venue === "uniswap-v4-base") {
    const liquidity = liquidityForAmounts({
      sqrtPriceX96, tickLower: args.tickLower, tickUpper: args.tickUpper, amount0: amounts.amount0, amount1: amounts.amount1,
    });
    if (liquidity <= 0n) throw new Error("The deposit does not add liquidity");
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
        amount0Min, amount1Min, recipient: args.owner, deadline, sqrtPriceX96: 0n,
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
      amount0Min, amount1Min, recipient: args.owner, deadline,
    }],
  });
  return { to: UNISWAP_V3_POSITION_MANAGER, data, value: "0", label: "Open the position" };
}

function increaseCall(pool: BasePool, tokenId: bigint, amounts: Amounts, sqrtPriceX96: bigint, tickLower: number, tickUpper: number, deadlineSeconds: number): EvmCall {
  const { amount0Min, amount1Min } = amounts;
  if (pool.venue === "uniswap-v4-base") {
    const liquidity = liquidityForAmounts({
      sqrtPriceX96, tickLower, tickUpper, amount0: amounts.amount0, amount1: amounts.amount1,
    });
    if (liquidity <= 0n) throw new Error("The deposit does not add liquidity");
    const increase = encodeAbiParameters(
      [{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }],
      [tokenId, liquidity, cap128(amounts.amount0), cap128(amounts.amount1), "0x"],
    );
    const settle = encodeAbiParameters([{ type: "address" }, { type: "address" }], [pool.token0.address, pool.token1.address]);
    const packed = encodeAbiParameters(UR_PARAMS.posmUnlockData, [
      toHex(Uint8Array.from([INCREASE_LIQUIDITY, V4_ACTION.SETTLE_PAIR])),
      [increase, settle],
    ]);
    const data = encodeFunctionData({
      abi: POSITION_MANAGER_ABI, functionName: "modifyLiquidities",
      args: [packed, BigInt(deadlineSeconds)],
    });
    return { to: UNISWAP_V4_POSITION_MANAGER, data, value: "0", label: "Add to the position" };
  }
  const data = encodeFunctionData({
    abi: V3_NPM, functionName: "increaseLiquidity",
    args: [{
      tokenId, amount0Desired: amounts.amount0, amount1Desired: amounts.amount1,
      amount0Min, amount1Min, deadline: BigInt(deadlineSeconds),
    }],
  });
  return { to: positionManager(pool), data, value: "0", label: "Add to the position" };
}

/** Spot output of `amountIn` through this pool, after the pool fee, before slippage. */
function quoteSamePool(amountIn: bigint, sqrtPriceX96: bigint, zeroForOne: boolean, feePips: number): bigint {
  if (amountIn <= 0n || sqrtPriceX96 <= 0n) throw new Error("A swap quote is required");
  const fee = (amountIn * BigInt(feePips)) / 1_000_000n;
  const net = amountIn - fee;
  if (net <= 0n) throw new Error("The amount is too small to swap");
  const out = zeroForOne
    ? (net * sqrtPriceX96 * sqrtPriceX96) / Q192
    : (net * Q192) / (sqrtPriceX96 * sqrtPriceX96);
  if (out <= 0n) throw new Error("The swap quotes no output");
  return out;
}

function liquidityMins(liquidity: bigint, sqrtPriceX96: bigint, tickLower: number, tickUpper: number, slippageBps: number): { amount0Min: bigint; amount1Min: bigint } {
  const floor = amountsForLiquidityFloor(liquidity, sqrtPriceX96, sqrtPriceAtTick(tickLower), sqrtPriceAtTick(tickUpper));
  return { amount0Min: minimumOut(floor.amount0, slippageBps), amount1Min: minimumOut(floor.amount1, slippageBps) };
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

function allowPositionManager(calls: EvmCall[], pool: BasePool, token: Address, spender: Address, amount: bigint, expiration: number): void {
  if (amount <= 0n) return;
  if (pool.venue === "uniswap-v4-base") {
    calls.push(tokenApprove(token, PERMIT2, amount, "Approve Permit2"));
    calls.push({
      to: PERMIT2, value: "0",
      data: encodeFunctionData({
        abi: PERMIT2_ABI, functionName: "approve",
        args: [token, spender, amount, expiration],
      }),
      label: "Allow the position manager",
    });
    return;
  }
  calls.push(tokenApprove(token, spender, amount, "Approve the position manager"));
}

function cap128(amount: bigint): bigint {
  return amount > UINT128_MAX ? UINT128_MAX : amount;
}

export const BASE_CALL_CHAIN_ID = BASE_CHAIN_ID;

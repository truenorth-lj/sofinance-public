import {
  decodeAbiParameters, encodeAbiParameters, encodeFunctionData, getAddress, parseAbi, toHex, type Address, type Hex,
} from "viem";
import { POSITION_MANAGER_ABI, UR_PARAMS, V4_ACTION } from "../uniswap-v4/open-abi";
import { amountsForLiquidityFloor } from "../uniswap-v4/position-value";
import { sqrtPriceAtTick } from "../uniswap-v4/tick-math";
import {
  AERODROME_POSITION_MANAGER, AERODROME_SWAP_ROUTER, BASE_CHAIN_ID, BASE_SWAP_FEE_BPS, NATIVE_ETH, PERMIT2,
  UNISWAP_V3_POSITION_MANAGER, UNISWAP_V3_SWAP_ROUTER, UNISWAP_V4_POSITION_MANAGER, WETH,
} from "./addresses";
import { platformFeeRaw, type BasePool } from "./catalog";
import { swappedLegRaw } from "./fee";
import { depositTargets, liquidityForAmounts, minimumOut, slippageFloor, swappedInput } from "./liquidity";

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

/** One quoted route from the deposit token to one pool token. `amountIn` is what this route spends. */
export type DepositRoute = {
  amountIn: bigint;
  hops: readonly QuotedHop[];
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
   * Quoted route when the input is not a pool token and the range needs one pool token.
   * Prefer `routes` when the range needs both. Each hop's `amountOut` is for that hop's input.
   * Hop 2's `amountOut` must be quoted against hop 1's slippage floor, not its unslipped output.
   */
  hops?: readonly QuotedHop[];
  /** Quoted routes to the pool tokens this range needs. Their `amountIn` values sum to the post-fee budget. */
  routes?: readonly DepositRoute[];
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
  const targets = depositTargets(sqrtPriceX96, args.tickLower, args.tickUpper);
  const split = side === null ? null : swappedInput({
    side, amount, targets, sqrtPriceX96, feePips: pool.feePips, platformFeeBps: BASE_SWAP_FEE_BPS,
  });
  const feeBase = swappedLegRaw({
    token: asToken, amountRaw: amount, pool, tickCurrent, sqrtPriceX96, tickLower: args.tickLower, tickUpper: args.tickUpper,
  });
  if (split && split.swapped !== feeBase) throw new Error("The fee base does not match the swap");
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
  if (feeBase === 0n) {
    const amounts = consumedMins({ amount0: side === 0 ? amount : 0n, amount1: side === 1 ? amount : 0n }, sqrtPriceX96, args, args.slippageBps);
    allowPositionManager(calls, pool, asToken, spender, amount, expiration);
    calls.push(mintOrIncrease(args, amounts, sqrtPriceX96, expiration));
    return { feeBaseRaw: 0n, platformFeeRaw: 0n, calls };
  }
  const budget = amount - fee;
  if (budget <= 0n) throw new Error("The amount is too small to swap");
  if (side === null) {
    const routes = depositRoutes(args, asToken, budget);
    const needed = neededSides(targets);
    const bought = new Map<Address, bigint>();
    for (const route of routes) {
      const last = route.hops[route.hops.length - 1]!;
      const outSide = poolSide(last.tokenOut, pool);
      if (outSide === null || !needed.has(outSide)) throw new Error("The swap must buy the token this range needs");
      if ((bought.get(last.tokenOut) ?? 0n) > 0n) throw new Error("The swap quotes the same pool token twice");
      pushSwap(calls, route.hops, route.amountIn, args.slippageBps, args.owner, args.nowSeconds);
      bought.set(last.tokenOut, minimumOut(last.amountOut, args.slippageBps));
    }
    for (const required of needed) {
      const tokenOut = required === 0 ? pool.token0.address : pool.token1.address;
      if ((bought.get(tokenOut) ?? 0n) <= 0n) throw new Error("The swap must buy the token this range needs");
    }
    pushFee(calls, asToken, fee, args.feeRecipient);
    const amount0 = bought.get(pool.token0.address) ?? 0n;
    const amount1 = bought.get(pool.token1.address) ?? 0n;
    const amounts = consumedMins({ amount0, amount1 }, sqrtPriceX96, args, args.slippageBps);
    if (amount0 > 0n) allowPositionManager(calls, pool, pool.token0.address, spender, amount0, expiration);
    if (amount1 > 0n) allowPositionManager(calls, pool, pool.token1.address, spender, amount1, expiration);
    calls.push(mintOrIncrease(args, amounts, sqrtPriceX96, expiration));
    return { feeBaseRaw: feeBase, platformFeeRaw: fee, calls };
  }
  const other = side === 0 ? pool.token1.address : pool.token0.address;
  const hopIn = split!.hopIn;
  const stay = split!.stay;
  if (hopIn <= 0n) throw new Error("The amount is too small to swap");
  const minOut = minimumOut(split!.quotedOut, args.slippageBps);
  calls.push(tokenApprove(asToken, swapRouter(pool), hopIn, "Approve the swap"));
  calls.push(swapCall(pool, asToken, other, hopIn, minOut, args.owner, args.nowSeconds));
  pushFee(calls, asToken, fee, args.feeRecipient);
  const amounts = consumedMins(
    side === 0 ? { amount0: stay, amount1: minOut } : { amount0: minOut, amount1: stay },
    sqrtPriceX96, args, args.slippageBps,
  );
  if (stay > 0n) allowPositionManager(calls, pool, asToken, spender, stay, expiration);
  allowPositionManager(calls, pool, other, spender, minOut, expiration);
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
  const amounts = consumedMins(
    { amount0: input.amount0, amount1: input.amount1 },
    input.sqrtPriceX96,
    { tickLower: input.tickLower, tickUpper: input.tickUpper },
    input.slippageBps,
  );
  calls.push(increaseCall(input.pool, input.tokenId, amounts, input.sqrtPriceX96, input.tickLower, input.tickUpper, deadline));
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
  // SETTLE_PAIR reverts when uncollected fees leave a credit (the pool owes the user). CLOSE_CURRENCY
  // pays a deficit and returns a credit to the caller, for each currency.
  const close0 = encodeAbiParameters([{ type: "address" }], [input.pool.token0.address]);
  const close1 = encodeAbiParameters([{ type: "address" }], [input.pool.token1.address]);
  return modify(
    input.pool, input.nowSeconds,
    [V4_ACTION.DECREASE_LIQUIDITY, INCREASE_LIQUIDITY, V4_ACTION.CLOSE_CURRENCY, V4_ACTION.CLOSE_CURRENCY],
    [decrease, increase, close0, close1],
    "Compound fees into the position",
  );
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
    amountIn = minOut;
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

function neededSides(targets: { only: 0 | 1 | null }): Set<0 | 1> {
  if (targets.only === 0) return new Set([0]);
  if (targets.only === 1) return new Set([1]);
  return new Set([0, 1]);
}

function depositRoutes(args: DepositArgs, tokenIn: Address, budget: bigint): readonly DepositRoute[] {
  const routes = args.routes ?? (args.hops?.length ? [{ amountIn: budget, hops: args.hops }] : []);
  if (!routes.length) throw new Error("A swap quote is required");
  let spent = 0n;
  for (const route of routes) {
    const first = route.hops[0];
    if (!first || first.tokenIn !== tokenIn || route.amountIn <= 0n) throw new Error("A swap quote is required");
    if (route.hops.some((hop, index) => index > 0 && hop.tokenIn !== route.hops[index - 1]!.tokenOut)) {
      throw new Error("A swap quote is required");
    }
    spent += route.amountIn;
  }
  if (spent !== budget) throw new Error("The swap routes do not use the deposit");
  return routes;
}

type Amounts = { amount0: bigint; amount1: bigint; amount0Min: bigint; amount1Min: bigint };

/**
 * Mint minimums from the liquidity the desired amounts can actually form.
 * The floor is on the amounts that liquidity consumes, so an off-center range does not
 * demand 99.5% of a token the mint will barely touch.
 */
function consumedMins(
  desired: { amount0: bigint; amount1: bigint },
  sqrtPriceX96: bigint,
  range: { tickLower: number; tickUpper: number },
  slippageBps: number,
): Amounts {
  const liquidity = liquidityForAmounts({
    sqrtPriceX96, tickLower: range.tickLower, tickUpper: range.tickUpper,
    amount0: desired.amount0, amount1: desired.amount1,
  });
  if (liquidity <= 0n) throw new Error("The deposit does not add liquidity");
  const expected = amountsForLiquidityFloor(liquidity, sqrtPriceX96, sqrtPriceAtTick(range.tickLower), sqrtPriceAtTick(range.tickUpper));
  return {
    amount0: desired.amount0,
    amount1: desired.amount1,
    amount0Min: slippageFloor(expected.amount0, slippageBps),
    amount1Min: slippageFloor(expected.amount1, slippageBps),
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
    const close0 = encodeAbiParameters([{ type: "address" }], [pool.token0.address]);
    const close1 = encodeAbiParameters([{ type: "address" }], [pool.token1.address]);
    const packed = encodeAbiParameters(UR_PARAMS.posmUnlockData, [
      toHex(Uint8Array.from([V4_ACTION.MINT_POSITION, V4_ACTION.CLOSE_CURRENCY, V4_ACTION.CLOSE_CURRENCY])),
      [mint, close0, close1],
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
    const close0 = encodeAbiParameters([{ type: "address" }], [pool.token0.address]);
    const close1 = encodeAbiParameters([{ type: "address" }], [pool.token1.address]);
    const packed = encodeAbiParameters(UR_PARAMS.posmUnlockData, [
      toHex(Uint8Array.from([INCREASE_LIQUIDITY, V4_ACTION.CLOSE_CURRENCY, V4_ACTION.CLOSE_CURRENCY])),
      [increase, close0, close1],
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

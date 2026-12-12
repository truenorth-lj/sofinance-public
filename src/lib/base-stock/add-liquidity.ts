import {
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  parseAbi,
  parseAbiParameters,
  type Address,
  type Hex,
} from "viem";
import { FEE_NOTE } from "./copy";
import { isSupportedChainId, V4_ADDRESSES, type SupportedChainId } from "./v4-addresses";
import { HOOK_SESSION_FEES, STOCK_HOURS_HOOK, isStockHoursPool, stockHoursPoolKey, type V4PoolKey } from "./stock-hours-hook";
import { readSlot0 } from "./swap-fee";
import { amountMaxForLiquidity, alignTicks, DEFAULT_SLIPPAGE_BPS, liquidityForAmounts, MAX_SLIPPAGE_BPS, sqrtPriceAtTick, ticksForPrices } from "./tick-math";

/** v4-periphery Actions.sol: MINT_POSITION then SETTLE_PAIR. */
const MINT_POSITION = 0x02;
const SETTLE_PAIR = 0x0d;
const ACTIONS: Hex = "0x020d";
const UINT128_MAX = (1n << 128n) - 1n;

const POSITION_MANAGER_ABI = parseAbi([
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
]);
const ERC20_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
]);
const PERMIT2_ABI = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);
const POOL_KEY_PARAMS = parseAbiParameters("address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks");
const MINT_PARAMS = parseAbiParameters(
  "(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, int24 tickLower, int24 tickUpper, uint256 liquidity, uint128 amount0Max, uint128 amount1Max, address owner, bytes hookData",
);
const SETTLE_PARAMS = parseAbiParameters("address currency0, address currency1");
const UNLOCK_PARAMS = parseAbiParameters("bytes actions, bytes[] params");

export type UnsignedStep = {
  kind: "erc20-approve" | "permit2-approve" | "modify-liquidities";
  to: Address;
  data: Hex;
  value: "0";
  chainId: SupportedChainId;
  summary: string;
};

export type AddLiquidityRequest = {
  chainId: number;
  poolId: string;
  recipient: string;
  amount0: string;
  amount1: string;
  tickLower?: number;
  tickUpper?: number;
  priceLower?: number;
  priceUpper?: number;
  sqrtPriceX96?: string;
  priceTick?: number;
  /** Price band for amount0Max and amount1Max, in basis points. Default is 50. */
  slippageBps?: number;
  deadline?: number;
  currency0?: string;
  currency1?: string;
  fee?: number;
  tickSpacing?: number;
  hooks?: string;
  now?: number;
};

export type AddLiquidityTx = {
  chainId: SupportedChainId;
  to: Address;
  data: Hex;
  value: "0";
  summary: string;
  signable: boolean;
  steps: UnsignedStep[];
  poolId: Hex;
  tickLower: number;
  tickUpper: number;
  liquidity: string;
  amount0: string;
  amount1: string;
  amount0Max: string;
  amount1Max: string;
  priceTick: number | null;
  symbol0: string;
  symbol1: string;
  hookFees: readonly { regime: string; label: string }[] | null;
  note: string;
};

const TICK_SPACING_CANDIDATES = [1, 10, 60, 100, 200] as const;
const ZERO_HOOK = getAddress("0x0000000000000000000000000000000000000000");

export function poolIdForKey(key: V4PoolKey): Hex {
  return keccak256(encodeAbiParameters(POOL_KEY_PARAMS, [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
}

export function buildAddLiquidityTx(input: AddLiquidityRequest): AddLiquidityTx {
  if (input.chainId === 8453) throw new Error("Base mainnet transactions are not built. Use chainId 84532 for the Stock Hours Hook pool.");
  if (!isSupportedChainId(input.chainId)) throw new Error("chainId must be 84532 (Base Sepolia)");
  const chain = V4_ADDRESSES[input.chainId];
  const poolId = normalizePoolId(input.poolId);
  const key = resolvePoolKey(input.chainId, poolId, input);
  if (poolIdForKey(key) !== poolId) throw new Error("pool key does not match poolId");
  const recipient = getAddress(input.recipient);
  assertRecipient(recipient, chain, key);
  let amount0 = parseAmount(input.amount0, "amount0");
  let amount1 = parseAmount(input.amount1, "amount1");
  if (input.currency0 !== undefined && getAddress(input.currency0).toLowerCase() !== key.currency0.toLowerCase()) {
    [amount0, amount1] = [amount1, amount0];
  }
  if (amount0 === 0n && amount1 === 0n) throw new Error("amount0 and amount1 cannot both be zero");
  if (key.currency0 === ZERO_HOOK || key.currency1 === ZERO_HOOK) throw new Error("native currency is not supported");

  const ticks = resolveTicks(input, key.tickSpacing);
  if (input.sqrtPriceX96 === undefined) throw new Error("The current pool price is required");
  const sqrtPrice = parseAmount(input.sqrtPriceX96, "sqrtPriceX96");
  const liquidity = liquidityForAmounts(
    sqrtPrice,
    sqrtPriceAtTick(ticks.tickLower),
    sqrtPriceAtTick(ticks.tickUpper),
    amount0,
    amount1,
  );
  if (liquidity <= 0n || liquidity > UINT128_MAX) throw new Error("those amounts mint no liquidity in this range");
  const slippageBps = resolveSlippageBps(input.slippageBps);
  const maxes = amountMaxForLiquidity(
    sqrtPrice,
    sqrtPriceAtTick(ticks.tickLower),
    sqrtPriceAtTick(ticks.tickUpper),
    liquidity,
    slippageBps,
  );
  const amount0Max = capUint128(maxes.amount0Max);
  const amount1Max = capUint128(maxes.amount1Max);

  const now = input.now ?? Math.floor(Date.now() / 1000);
  const deadline = input.deadline ?? now + 60 * 60;
  if (!Number.isInteger(deadline) || deadline <= now) throw new Error("deadline must be a future unix time");
  if (deadline > 2 ** 48 - 1) throw new Error("deadline is too far ahead");

  const hook = isStockHoursPool(poolId);
  const symbol0 = hook ? STOCK_HOURS_HOOK.symbol0 : "token0";
  const symbol1 = hook ? STOCK_HOURS_HOOK.symbol1 : "token1";
  const steps: UnsignedStep[] = [];
  for (const [token, amountMax, symbol] of [[key.currency0, amount0Max, symbol0], [key.currency1, amount1Max, symbol1]] as const) {
    if (amountMax === 0n) continue;
    const baseUnits = amountMax.toString();
    steps.push({
      kind: "erc20-approve",
      to: token,
      data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [chain.permit2, amountMax] }),
      value: "0",
      chainId: chain.chainId,
      summary: `Approve Permit2 to spend ${baseUnits} base units of ${symbol}.`,
    });
    steps.push({
      kind: "permit2-approve",
      to: chain.permit2,
      data: encodeFunctionData({
        abi: PERMIT2_ABI,
        functionName: "approve",
        args: [token, chain.positionManager, amountMax, deadline],
      }),
      value: "0",
      chainId: chain.chainId,
      summary: `Permit2 allows the PositionManager to pull ${baseUnits} base units of ${symbol} until the deadline.`,
    });
  }

  const mintParams = encodeAbiParameters(MINT_PARAMS, [
    key,
    ticks.tickLower,
    ticks.tickUpper,
    liquidity,
    amount0Max,
    amount1Max,
    recipient,
    "0x",
  ]);
  const settleParams = encodeAbiParameters(SETTLE_PARAMS, [key.currency0, key.currency1]);
  const unlock = encodeAbiParameters(UNLOCK_PARAMS, [ACTIONS, [mintParams, settleParams]]);
  const data = encodeFunctionData({
    abi: POSITION_MANAGER_ABI,
    functionName: "modifyLiquidities",
    args: [unlock, BigInt(deadline)],
  });
  const network = chain.name;
  const priceNote = input.priceTick !== undefined ? `Current pool tick ${input.priceTick}. ` : "";
  const review = chain.signable
    ? "Your wallet can sign these Base Sepolia steps. This server does not sign or broadcast."
    : "Shown for review on Base mainnet. This server does not ask a wallet to sign or broadcast it.";
  const summary = `Unsigned add-liquidity transaction on ${network}. ${priceNote}MINT_POSITION (${MINT_POSITION}) and SETTLE_PAIR (${SETTLE_PAIR}) via PositionManager.modifyLiquidities, ticks ${ticks.tickLower} to ${ticks.tickUpper}. Permit2 approvals are separate unsigned steps. ${review} ${FEE_NOTE}.`;
  steps.push({
    kind: "modify-liquidities",
    to: chain.positionManager,
    data,
    value: "0",
    chainId: chain.chainId,
    summary,
  });

  return {
    chainId: chain.chainId,
    to: chain.positionManager,
    data,
    value: "0",
    summary,
    signable: chain.signable,
    steps,
    poolId,
    tickLower: ticks.tickLower,
    tickUpper: ticks.tickUpper,
    liquidity: liquidity.toString(),
    amount0: amount0.toString(),
    amount1: amount1.toString(),
    amount0Max: amount0Max.toString(),
    amount1Max: amount1Max.toString(),
    priceTick: input.priceTick ?? null,
    symbol0,
    symbol1,
    hookFees: hook ? HOOK_SESSION_FEES.map((row) => ({ regime: row.regime, label: row.label })) : null,
    note: FEE_NOTE,
  };
}

const DYNAMIC_FEE = 0x800000;

/**
 * Read the current slot0 when the caller did not supply a price, then build the unsigned steps.
 * Base mainnet is refused inside `buildAddLiquidityTx`.
 */
export async function prepareAddLiquidityTx(input: AddLiquidityRequest, fetcher: typeof fetch = fetch): Promise<AddLiquidityTx> {
  if (input.sqrtPriceX96 !== undefined || input.chainId !== 84532) return buildAddLiquidityTx(input);
  const slot = await readSlot0(normalizePoolId(input.poolId), V4_ADDRESSES[84532].stateView, fetcher);
  if (!slot) throw new Error("The current pool price could not be read");
  return buildAddLiquidityTx({ ...input, sqrtPriceX96: slot.sqrtPriceX96.toString(), priceTick: slot.tick });
}

/**
 * Try the published token pair against a static fee and the dynamic-fee flag.
 * A caller may supply the pool's hook. A key is returned only when its id equals the indexer pool id.
 */
export function matchListedPoolKey(input: {
  poolId: string;
  tokenAddress: string;
  quoteAddress: string;
  feeTierPct: number | null;
  hooks?: string;
}): V4PoolKey | null {
  const fees = feeCandidates(input.feeTierPct);
  const [currency0, currency1] = sortCurrencies(input.tokenAddress, input.quoteAddress);
  const poolId = normalizePoolId(input.poolId);
  const hooks = input.hooks === undefined ? ZERO_HOOK : getAddress(input.hooks);
  for (const fee of fees) {
    for (const tickSpacing of TICK_SPACING_CANDIDATES) {
      const key = { currency0, currency1, fee, tickSpacing, hooks };
      if (poolIdForKey(key) === poolId) return key;
    }
  }
  return null;
}

function feeCandidates(feeTierPct: number | null): number[] {
  if (feeTierPct === null) return [DYNAMIC_FEE];
  const fee = Math.round(feeTierPct * 10_000);
  if (!Number.isInteger(fee) || fee < 0 || fee > 0xffffff || fee === DYNAMIC_FEE) return [DYNAMIC_FEE];
  return [fee, DYNAMIC_FEE];
}

function resolveSlippageBps(value: number | undefined): number {
  if (value === undefined) return DEFAULT_SLIPPAGE_BPS;
  if (!Number.isInteger(value) || value < 0 || value > MAX_SLIPPAGE_BPS) {
    throw new Error(`slippageBps must be an integer from 0 to ${MAX_SLIPPAGE_BPS}`);
  }
  return value;
}

function capUint128(amount: bigint): bigint {
  if (amount > UINT128_MAX) throw new Error("amountMax is too large");
  return amount;
}

function assertRecipient(recipient: Address, chain: { positionManager: Address; poolManager: Address; permit2: Address }, key: V4PoolKey): void {
  const blocked = new Set([
    ZERO_HOOK.toLowerCase(),
    "0x0000000000000000000000000000000000000001",
    "0x0000000000000000000000000000000000000002",
    chain.positionManager.toLowerCase(),
    chain.poolManager.toLowerCase(),
    chain.permit2.toLowerCase(),
    key.currency0.toLowerCase(),
    key.currency1.toLowerCase(),
  ]);
  if (blocked.has(recipient.toLowerCase())) {
    throw new Error("recipient cannot be the zero address, 0x1, 0x2, or a contract in this transaction");
  }
}

function resolvePoolKey(chainId: SupportedChainId, poolId: Hex, input: AddLiquidityRequest): V4PoolKey {
  if (isStockHoursPool(poolId)) {
    if (chainId !== STOCK_HOURS_HOOK.chainId) throw new Error("The Stock Hours Hook pool is on Base Sepolia");
    return stockHoursPoolKey();
  }
  if (input.currency0 === undefined || input.currency1 === undefined || input.fee === undefined || input.tickSpacing === undefined || input.hooks === undefined) {
    throw new Error("This pool needs currency0, currency1, fee, tickSpacing and hooks");
  }
  const [currency0, currency1] = sortCurrencies(input.currency0, input.currency1);
  if (!Number.isInteger(input.fee) || input.fee < 0 || input.fee > 0xffffff) throw new Error("fee must fit uint24");
  if (!Number.isInteger(input.tickSpacing) || input.tickSpacing <= 0) throw new Error("tick spacing must be positive");
  return { currency0, currency1, fee: input.fee, tickSpacing: input.tickSpacing, hooks: getAddress(input.hooks) };
}

function resolveTicks(input: AddLiquidityRequest, spacing: number): { tickLower: number; tickUpper: number } {
  const ticksPartial = (input.tickLower === undefined) !== (input.tickUpper === undefined);
  const pricesPartial = (input.priceLower === undefined) !== (input.priceUpper === undefined);
  if (ticksPartial || pricesPartial) throw new Error("Pass both bounds of the range");
  if (input.tickLower !== undefined && input.tickUpper !== undefined) {
    const ticks = alignTicks(input.tickLower, input.tickUpper, spacing);
    if (ticks.tickLower !== input.tickLower || ticks.tickUpper !== input.tickUpper) {
      throw new Error(`ticks must be multiples of ${spacing}`);
    }
    return ticks;
  }
  if (input.priceLower === undefined || input.priceUpper === undefined) {
    throw new Error("Pass tickLower and tickUpper, or priceLower and priceUpper");
  }
  return ticksForPrices(input.priceLower, input.priceUpper, spacing);
}

function sortCurrencies(left: string, right: string): [Address, Address] {
  const a = getAddress(left);
  const b = getAddress(right);
  if (a.toLowerCase() === b.toLowerCase()) throw new Error("the two currencies must differ");
  return a.toLowerCase() < b.toLowerCase() ? [a, b] : [b, a];
}

function normalizePoolId(value: string): Hex {
  const id = value.trim().toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(id)) throw new Error("poolId must be a 32-byte id");
  return id as Hex;
}

function parseAmount(value: string, label: string): bigint {
  if (!/^\d+$/.test(value)) throw new Error(`${label} must be a base-unit integer`);
  const parsed = BigInt(value);
  const max = label === "sqrtPriceX96" ? (1n << 160n) - 1n : UINT128_MAX;
  if (parsed > max) throw new Error(`${label} is too large`);
  return parsed;
}

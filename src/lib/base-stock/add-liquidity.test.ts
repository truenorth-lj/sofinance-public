import { decodeFunctionData, encodeFunctionResult, parseAbi } from "viem";
import { describe, expect, it } from "vitest";
import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import { buildAddLiquidityTx, matchListedPoolKey, poolIdForKey, prepareAddLiquidityTx } from "./add-liquidity";
import { US_STOCK_LP_MESSAGE, assertStockLpAllowed, stockLpBlocked } from "./geoblock";
import { HOOK_SESSION_FEES, STOCK_HOURS_HOOK, stockHoursPoolKey } from "./stock-hours-hook";
import { stateViewAbi } from "./swap-fee";
import { amountMaxForLiquidity, amountsForLiquidity, DEFAULT_SLIPPAGE_BPS, sqrtPriceAtTick } from "./tick-math";
import { sqrtPriceAtTick as engineSqrtPriceAtTick } from "@sofinance/engine/protocols/uniswap-v4/tick-math";
import { V4_ADDRESSES } from "./v4-addresses";

const RECIPIENT = "0x1111111111111111111111111111111111111111";
const ONE = "1000000000000000000";
const LIVE_SQRT = 79163455037751263666615086351n;

const hookRequest = {
  chainId: 84532 as const,
  poolId: STOCK_HOURS_HOOK.poolId,
  recipient: RECIPIENT,
  tickLower: -60,
  tickUpper: 60,
  amount0: ONE,
  amount1: ONE,
  now: 1_700_000_000,
};

const priced = { ...hookRequest, sqrtPriceX96: LIVE_SQRT.toString(), priceTick: -17 };

describe("stock hours hook pool id", () => {
  it("matches the pool id published with the hook", () => {
    expect(poolIdForKey(stockHoursPoolKey())).toBe(STOCK_HOURS_HOOK.poolId);
  });
});

describe("tick math", () => {
  it("puts tick 0 at 2^96", () => {
    expect(sqrtPriceAtTick(0)).toBe(1n << 96n);
  });

  it("matches the engine Uniswap TickMath port", () => {
    for (const tick of [0, 1, -1, 60, -60, 887272, -887272]) {
      expect(sqrtPriceAtTick(tick)).toBe(engineSqrtPriceAtTick(tick));
    }
  });
});

describe("unsigned add liquidity", () => {
  it("builds MINT_POSITION and SETTLE_PAIR plus Permit2 steps, and does not sign", () => {
    const tx = buildAddLiquidityTx(priced);
    expect(tx.chainId).toBe(84532);
    expect(tx.to).toBe(V4_ADDRESSES[84532].positionManager);
    expect(tx.value).toBe("0");
    expect(tx.signable).toBe(true);
    expect(tx.steps.map((step) => step.kind)).toEqual([
      "erc20-approve", "permit2-approve", "erc20-approve", "permit2-approve", "modify-liquidities",
    ]);
    expect(tx.steps.every((step) => step.value === "0" && step.chainId === 84532)).toBe(true);
    expect(tx.hookFees?.map((row) => row.label)).toEqual(HOOK_SESSION_FEES.map((row) => row.label));
    expect(tx.summary).toContain("MINT_POSITION");
    expect(tx.summary).toContain("SETTLE_PAIR");
    expect(tx.summary).toContain("Current pool tick -17");
    expect(tx.summary).toContain("Fees not guaranteed");
    expect(tx.priceTick).toBe(-17);
    const lower = sqrtPriceAtTick(-60);
    const upper = sqrtPriceAtTick(60);
    const capped = amountMaxForLiquidity(LIVE_SQRT, lower, upper, BigInt(tx.liquidity), DEFAULT_SLIPPAGE_BPS);
    expect(BigInt(tx.amount0Max)).toBe(capped.amount0Max);
    expect(BigInt(tx.amount1Max)).toBe(capped.amount1Max);
    const movedUp = amountsForLiquidity(sqrtPriceAtTick(-15), lower, upper, BigInt(tx.liquidity));
    const movedDown = amountsForLiquidity(sqrtPriceAtTick(-19), lower, upper, BigInt(tx.liquidity));
    expect(BigInt(tx.amount1Max)).toBeGreaterThanOrEqual(movedUp.amount1);
    expect(BigInt(tx.amount0Max)).toBeGreaterThanOrEqual(movedDown.amount0);
    const tight = buildAddLiquidityTx({ ...priced, slippageBps: 0 });
    expect(BigInt(tight.amount1Max)).toBeLessThan(movedUp.amount1);
    const approve = decodeFunctionData({
      abi: parseAbi(["function approve(address spender, uint256 amount)"]),
      data: tx.steps[0]!.data,
    });
    expect(approve.args[1]).toBe(BigInt(tx.amount0Max));
    expect(tx.steps[0]!.summary).toContain(tx.amount0Max);
    const permit = decodeFunctionData({
      abi: parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]),
      data: tx.steps[1]!.data,
    });
    expect(permit.args[2]).toBe(BigInt(tx.amount0Max));
    expect(tx.steps[1]!.summary).toContain(tx.amount0Max);
    const approve1 = decodeFunctionData({
      abi: parseAbi(["function approve(address spender, uint256 amount)"]),
      data: tx.steps[2]!.data,
    });
    expect(approve1.args[1]).toBe(BigInt(tx.amount1Max));
    expect(tx.steps[2]!.summary).toContain(tx.amount1Max);
    expect(JSON.stringify(tx)).not.toMatch(/private key/i);

    const decoded = decodeFunctionData({
      abi: parseAbi(["function modifyLiquidities(bytes unlockData, uint256 deadline) payable"]),
      data: tx.data,
    });
    expect(decoded.functionName).toBe("modifyLiquidities");
    expect(decoded.args[1]).toBe(1_700_000_000n + 3600n);
    const unlock = decoded.args[0].toLowerCase();
    expect(unlock).toContain("020d");
  });

  it("refuses Base mainnet, a missing price, a bad recipient, and a mismatched pool key", () => {
    expect(() => buildAddLiquidityTx({ ...priced, chainId: 8453 })).toThrow(/mainnet/);
    expect(() => buildAddLiquidityTx({ ...hookRequest, chainId: 1 })).toThrow(/84532/);
    expect(() => buildAddLiquidityTx(hookRequest)).toThrow(/current pool price/);
    expect(() => buildAddLiquidityTx({ ...priced, recipient: "0x0000000000000000000000000000000000000001" })).toThrow(/0x1, 0x2/);
    expect(() => buildAddLiquidityTx({ ...priced, slippageBps: 1001 })).toThrow(/slippageBps/);
    expect(() => buildAddLiquidityTx({ ...priced, recipient: "0x0000000000000000000000000000000000000002" })).toThrow(/recipient/);
    expect(() => buildAddLiquidityTx({ ...priced, recipient: V4_ADDRESSES[84532].positionManager })).toThrow(/recipient/);
    expect(() => buildAddLiquidityTx({ ...priced, recipient: V4_ADDRESSES[84532].poolManager })).toThrow(/recipient/);
    expect(() => buildAddLiquidityTx({ ...priced, recipient: V4_ADDRESSES[84532].permit2 })).toThrow(/recipient/);
    expect(() => buildAddLiquidityTx({ ...priced, recipient: STOCK_HOURS_HOOK.currency0 })).toThrow(/recipient/);
    expect(() => buildAddLiquidityTx({ ...priced, recipient: STOCK_HOURS_HOOK.currency1 })).toThrow(/recipient/);
    const backwards = {
      ...stockHoursPoolKey(),
      hooks: "0x0000000000000000000000000000000000000001" as const,
    };
    const swapped = buildAddLiquidityTx({
      chainId: 84532,
      poolId: poolIdForKey(backwards),
      recipient: RECIPIENT,
      amount0: "1",
      amount1: "2",
      tickLower: -60,
      tickUpper: 60,
      currency0: backwards.currency1,
      currency1: backwards.currency0,
      fee: backwards.fee,
      tickSpacing: backwards.tickSpacing,
      hooks: backwards.hooks,
      now: 1_700_000_000,
      sqrtPriceX96: (1n << 96n).toString(),
    });
    expect(swapped.amount0).toBe("2");
    expect(swapped.amount1).toBe("1");
    expect(() => buildAddLiquidityTx({
      chainId: 84532,
      poolId: `0x${"11".repeat(32)}`,
      recipient: RECIPIENT,
      tickLower: -60,
      tickUpper: 60,
      amount0: ONE,
      amount1: ONE,
      sqrtPriceX96: LIVE_SQRT.toString(),
      currency0: STOCK_HOURS_HOOK.currency0,
      currency1: STOCK_HOURS_HOOK.currency1,
      fee: 3000,
      tickSpacing: 60,
      hooks: "0x0000000000000000000000000000000000000000",
      now: 1,
    })).toThrow(/does not match/);
  });

  it("matches a dynamic-fee key only when the id matches, including a supplied hook", () => {
    const dynamic = {
      currency0: stockHoursPoolKey().currency0,
      currency1: stockHoursPoolKey().currency1,
      fee: 0x800000,
      tickSpacing: 60,
      hooks: "0x0000000000000000000000000000000000000000" as const,
    };
    const id = poolIdForKey(dynamic);
    expect(matchListedPoolKey({
      poolId: id,
      tokenAddress: dynamic.currency1,
      quoteAddress: dynamic.currency0,
      feeTierPct: null,
    })).toEqual(dynamic);
    expect(matchListedPoolKey({
      poolId: id,
      tokenAddress: dynamic.currency0,
      quoteAddress: dynamic.currency1,
      feeTierPct: 0.2025,
    })?.fee).toBe(0x800000);
    const hooked = stockHoursPoolKey();
    expect(matchListedPoolKey({
      poolId: poolIdForKey(hooked),
      tokenAddress: hooked.currency0,
      quoteAddress: hooked.currency1,
      feeTierPct: null,
    })).toBeNull();
    expect(matchListedPoolKey({
      poolId: poolIdForKey(hooked),
      tokenAddress: hooked.currency0,
      quoteAddress: hooked.currency1,
      feeTierPct: null,
      hooks: hooked.hooks,
    })?.hooks).toBe(hooked.hooks);
  });

  it("reads slot0 when the price is omitted", async () => {
    const encoded = encodeFunctionResult({
      abi: stateViewAbi,
      functionName: "getSlot0",
      result: [LIVE_SQRT, -17, 0, 10000],
    });
    const restore = setFetchReplay(async () => Response.json({ jsonrpc: "2.0", id: 1, result: encoded }));
    try {
      const tx = await prepareAddLiquidityTx(hookRequest);
      expect(tx.priceTick).toBe(-17);
      expect(tx.summary).toContain("Current pool tick -17");
    } finally {
      restore();
    }
  });
});

describe("US stock LP block", () => {
  it("blocks US and leaves every other country, including unknown, alone", () => {
    expect(stockLpBlocked("US")).toBe(true);
    expect(stockLpBlocked(" us ")).toBe(true);
    expect(stockLpBlocked("TW")).toBe(false);
    expect(stockLpBlocked(null)).toBe(false);
    expect(() => assertStockLpAllowed("US")).toThrow(US_STOCK_LP_MESSAGE);
    expect(() => assertStockLpAllowed(null)).not.toThrow();
  });
});

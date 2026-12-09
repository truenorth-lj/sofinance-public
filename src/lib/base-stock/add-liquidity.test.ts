import { decodeFunctionData, parseAbi } from "viem";
import { describe, expect, it } from "vitest";
import { buildAddLiquidityTx, poolIdForKey } from "./add-liquidity";
import { US_STOCK_LP_MESSAGE, assertStockLpAllowed, stockLpBlocked } from "./geoblock";
import { HOOK_SESSION_FEES, STOCK_HOURS_HOOK, stockHoursPoolKey } from "./stock-hours-hook";
import { sqrtPriceAtTick } from "./tick-math";
import { V4_ADDRESSES } from "./v4-addresses";

const RECIPIENT = "0x0000000000000000000000000000000000000001";
const ONE = "1000000000000000000";

const hookRequest = {
  chainId: 84532,
  poolId: STOCK_HOURS_HOOK.poolId,
  recipient: RECIPIENT,
  tickLower: -60,
  tickUpper: 60,
  amount0: ONE,
  amount1: ONE,
  now: 1_700_000_000,
};

describe("stock hours hook pool id", () => {
  it("matches the pool id published with the hook", () => {
    expect(poolIdForKey(stockHoursPoolKey())).toBe(STOCK_HOURS_HOOK.poolId);
  });
});

describe("tick math", () => {
  it("puts tick 0 at 2^96", () => {
    expect(sqrtPriceAtTick(0)).toBe(1n << 96n);
  });
});

describe("unsigned add liquidity", () => {
  it("builds MINT_POSITION and SETTLE_PAIR plus Permit2 steps, and does not sign", () => {
    const tx = buildAddLiquidityTx(hookRequest);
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
    expect(tx.summary).toContain("Fees not guaranteed");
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

  it("refuses Base mainnet signing and a mismatched pool key", () => {
    const mainnet = buildAddLiquidityTx({
      ...hookRequest,
      chainId: 8453,
      poolId: poolIdForKey({ ...stockHoursPoolKey(), hooks: "0x0000000000000000000000000000000000000001" }),
      currency0: STOCK_HOURS_HOOK.currency0,
      currency1: STOCK_HOURS_HOOK.currency1,
      fee: STOCK_HOURS_HOOK.fee,
      tickSpacing: 60,
      hooks: "0x0000000000000000000000000000000000000001",
    });
    expect(mainnet.signable).toBe(false);
    expect(mainnet.to).toBe(V4_ADDRESSES[8453].positionManager);
    expect(mainnet.summary).toContain("Base mainnet");
    expect(() => buildAddLiquidityTx({ ...hookRequest, chainId: 1 })).toThrow(/8453/);
    const backwards = {
      ...stockHoursPoolKey(),
      hooks: "0x0000000000000000000000000000000000000001" as const,
    };
    const swapped = buildAddLiquidityTx({
      chainId: 8453,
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
      chainId: 8453,
      poolId: `0x${"11".repeat(32)}`,
      recipient: RECIPIENT,
      tickLower: -60,
      tickUpper: 60,
      amount0: ONE,
      amount1: ONE,
      currency0: STOCK_HOURS_HOOK.currency0,
      currency1: STOCK_HOURS_HOOK.currency1,
      fee: 3000,
      tickSpacing: 60,
      hooks: "0x0000000000000000000000000000000000000000",
      now: 1,
    })).toThrow(/does not match/);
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

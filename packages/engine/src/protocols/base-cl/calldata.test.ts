import { getAddress } from "viem";
import { describe, expect, it } from "vitest";
import { PERMIT2, USDC } from "./addresses";
import { basePoolById } from "./catalog";
import { planDeposit } from "./calldata";

const lbtc = basePoolById("0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6")!;
const v4 = basePoolById("0x119e84276578b845bee46a85be30924b7739c151dadaad4f42d6f5869f60a6a3")!;
const owner = getAddress("0x2222222222222222222222222222222222222222");
const feeWallet = getAddress("0x1111111111111111111111111111111111111111");
const now = 1_700_000_000;

describe("Base deposit calldata", () => {
  it("approves Permit2 and mints when a pool token is deposited on its own side", () => {
    const plan = planDeposit({
      pool: lbtc, owner, token: lbtc.token1.address, amountRaw: 1_000_000n,
      tickLower: 0, tickUpper: 10, feeRecipient: feeWallet, nowSeconds: now,
    });
    expect(plan.feeBaseRaw).toBe(0n);
    expect(plan.platformFeeRaw).toBe(0n);
    expect(plan.calls.map((call) => call.to)).toEqual([lbtc.token1.address, PERMIT2, getAddress("0x827922686190790b37229fd06084350E74485b72")]);
    expect(plan.calls[0]!.data.startsWith("0x095ea7b3")).toBe(true);
    expect(plan.calls.every((call) => call.to !== feeWallet)).toBe(true);
    expect(plan.calls.every((call) => call.value === "0")).toBe(true);
  });

  it("takes 10 bps of a USDC deposit and does not send the fee transaction to the fee wallet", () => {
    const plan = planDeposit({
      pool: lbtc, owner, token: USDC, amountRaw: 1_000_000n,
      tickLower: 0, tickUpper: 10, feeRecipient: feeWallet, nowSeconds: now, swapOutMinimum: 1n,
    });
    expect(plan.platformFeeRaw).toBe(1_000n);
    expect(plan.calls[0]!.to).toBe(USDC);
    expect(plan.calls[0]!.to).not.toBe(feeWallet);
    expect(plan.calls.some((call) => call.label === "Swap into the pool token")).toBe(true);
  });

  it("wraps ETH before it is added, and the wrap is not the fee", () => {
    const wethPool = basePoolById("0x03bf20662f76312aec31ef28d4a024e1eca108af")!;
    const plan = planDeposit({
      pool: wethPool, owner, token: "0x0000000000000000000000000000000000000000", amountRaw: 10n ** 18n,
      tickLower: wethPool.tickCurrent + 1, tickUpper: wethPool.tickCurrent + 20,
      feeRecipient: null, nowSeconds: now,
    });
    expect(plan.calls[0]!.label).toBe("Wrap ETH");
    expect(plan.calls[0]!.value).toBe((10n ** 18n).toString());
    expect(plan.platformFeeRaw).toBe(0n);
  });

  it("swaps half of an in-range pool-token deposit and approves the router for that half", () => {
    const plan = planDeposit({
      pool: lbtc, owner, token: lbtc.token1.address, amountRaw: 1_000_000n,
      tickLower: -20, tickUpper: 0, feeRecipient: feeWallet, nowSeconds: now,
    });
    expect(plan.feeBaseRaw).toBe(500_000n);
    expect(plan.platformFeeRaw).toBe(500n);
    expect(plan.calls.some((call) => call.label === "Approve the swap")).toBe(true);
    expect(plan.calls.some((call) => call.label === "Swap into the pool token")).toBe(true);
    expect(plan.calls.every((call) => call.to !== feeWallet)).toBe(true);
  });

  it("opens the v4 pool through the Base position manager", () => {
    const plan = planDeposit({
      pool: v4, owner, token: v4.token0.address, amountRaw: 1000n,
      tickLower: v4.tickCurrent - v4.tickSpacing * 4, tickUpper: v4.tickCurrent - v4.tickSpacing,
      feeRecipient: null, nowSeconds: now, liquidity: 1n,
    });
    expect(plan.calls.at(-1)!.to).toBe(getAddress("0x7c5f5a4bbd8fd63184577525326123b519429bdc"));
    expect(plan.platformFeeRaw).toBe(0n);
  });
});

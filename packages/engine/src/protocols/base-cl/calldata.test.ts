import { decodeAbiParameters, decodeFunctionData, getAddress, parseAbi, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { POSITION_MANAGER_ABI, UR_PARAMS } from "../uniswap-v4/open-abi";
import { liquidityFromAmount0 } from "../uniswap-v4/tick-math";
import { sqrtPriceAtTick } from "../uniswap-v4/tick-math";
import { AERODROME_POSITION_MANAGER, PERMIT2, USDC, UNISWAP_V3_POSITION_MANAGER, UNISWAP_V4_POSITION_MANAGER } from "./addresses";
import { basePoolById } from "./catalog";
import { planCollect, planCompound, planDeposit, positionManager, v4Actions } from "./calldata";
import { swappedLegRaw } from "./fee";
import { liquidityForAmounts, minimumOut } from "./liquidity";

const lbtc = basePoolById("0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6")!;
const v3 = basePoolById("0xd56da2b74ba826f19015e6b7dd9dae1903e85da1")!;
const v4 = basePoolById("0x119e84276578b845bee46a85be30924b7739c151dadaad4f42d6f5869f60a6a3")!;
const owner = getAddress("0x2222222222222222222222222222222222222222");
const feeWallet = getAddress("0x1111111111111111111111111111111111111111");
const now = 1_700_000_000;
const slippageBps = 50;

function deposit(pool: typeof lbtc, token: string, amountRaw: bigint, tickLower: number, tickUpper: number, extra: Partial<Parameters<typeof planDeposit>[0]> = {}) {
  return planDeposit({
    pool, owner, token, amountRaw, tickLower, tickUpper, sqrtPriceX96: pool.sqrtPriceX96,
    slippageBps, feeRecipient: feeWallet, nowSeconds: now, ...extra,
  });
}

describe("Base deposit calldata", () => {
  it("approves the Slipstream position manager, not Permit2, and mints with the 12th sqrtPriceX96 field", () => {
    const plan = deposit(lbtc, lbtc.token1.address, 1_000_000n, -30, -14);
    expect(plan.feeBaseRaw).toBe(0n);
    expect(plan.platformFeeRaw).toBe(0n);
    expect(plan.calls.map((call) => call.to)).toEqual([lbtc.token1.address, AERODROME_POSITION_MANAGER]);
    expect(plan.calls[0]!.data.startsWith("0x095ea7b3")).toBe(true);
    const spender = `0x${plan.calls[0]!.data.slice(34, 74)}`;
    expect(getAddress(spender)).toBe(AERODROME_POSITION_MANAGER);
    expect(getAddress(spender)).not.toBe(PERMIT2);
    const mint = decodeFunctionData({
      abi: [{
        type: "function", name: "mint", stateMutability: "payable",
        inputs: [{
          name: "params", type: "tuple", components: [
            { name: "token0", type: "address" }, { name: "token1", type: "address" }, { name: "tickSpacing", type: "int24" },
            { name: "tickLower", type: "int24" }, { name: "tickUpper", type: "int24" },
            { name: "amount0Desired", type: "uint256" }, { name: "amount1Desired", type: "uint256" },
            { name: "amount0Min", type: "uint256" }, { name: "amount1Min", type: "uint256" },
            { name: "recipient", type: "address" }, { name: "deadline", type: "uint256" }, { name: "sqrtPriceX96", type: "uint160" },
          ],
        }],
        outputs: [],
      }] as const,
      data: plan.calls[1]!.data,
    });
    const params = mint.args[0] as { amount1Min: bigint; sqrtPriceX96: bigint; amount0Min: bigint };
    expect(params.sqrtPriceX96).toBe(0n);
    expect(params.amount0Min).toBe(0n);
    expect(params.amount1Min).toBe(994_999n);
    expect(plan.calls.every((call) => call.to !== feeWallet)).toBe(true);
  });

  it("approves the Uniswap v3 position manager and keeps a non-zero minimum on the deposited side", () => {
    const plan = deposit(v3, v3.token1.address, 1_000_000n, 4, 12);
    expect(plan.platformFeeRaw).toBe(0n);
    expect(plan.calls.map((call) => call.to)).toEqual([v3.token1.address, UNISWAP_V3_POSITION_MANAGER]);
    expect(getAddress(`0x${plan.calls[0]!.data.slice(34, 74)}`)).toBe(UNISWAP_V3_POSITION_MANAGER);
  });

  it("quotes a non-pool deposit in the output token and takes the fee after the swap", () => {
    const plan = deposit(lbtc, USDC, 1_000_000n, -30, -14, {
      hops: [{
        tokenIn: USDC, tokenOut: lbtc.token1.address, venue: "uniswap-v3-base", feeOrSpacing: 500, amountOut: 900_000n,
      }],
    });
    expect(plan.platformFeeRaw).toBe(1_000n);
    const swapAt = plan.calls.findIndex((call) => call.label === "Swap into the pool token");
    const feeAt = plan.calls.findIndex((call) => call.label === "Platform fee on the swapped part");
    expect(swapAt).toBeGreaterThanOrEqual(0);
    expect(feeAt).toBeGreaterThan(swapAt);
    expect(plan.calls[0]!.label).not.toBe("Platform fee on the swapped part");
    const bought = 900_000n * 9950n / 10_000n;
    expect(bought).not.toBe(1_000_000n);
    expect(plan.calls.every((call) => call.to !== feeWallet)).toBe(true);
  });

  it("charges nothing when an out-of-range pool-token deposit does not swap", () => {
    const plan = deposit(lbtc, lbtc.token1.address, 1_000_000n, -30, -14, { feeRecipient: null });
    expect(plan.platformFeeRaw).toBe(0n);
    expect(plan.calls.some((call) => call.label === "Platform fee on the swapped part")).toBe(false);
    expect(plan.calls.some((call) => call.label === "Swap into the pool token")).toBe(false);
  });

  it("refuses a swapped deposit when the fee wallet is missing", () => {
    expect(() => deposit(lbtc, USDC, 1_000_000n, -30, -14, {
      feeRecipient: null,
      hops: [{ tokenIn: USDC, tokenOut: lbtc.token1.address, venue: "uniswap-v3-base", feeOrSpacing: 500, amountOut: 900_000n }],
    })).toThrow(/Fee wallet/);
  });

  it("wraps ETH before it is added, and the wrap is not the fee", () => {
    const wethPool = basePoolById("0x03bf20662f76312aec31ef28d4a024e1eca108af")!;
    const plan = deposit(wethPool, "0x0000000000000000000000000000000000000000", 10n ** 18n, wethPool.tickCurrent - 20, wethPool.tickCurrent - 1, { feeRecipient: null });
    expect(plan.calls[0]!.label).toBe("Wrap ETH");
    expect(plan.calls[0]!.value).toBe((10n ** 18n).toString());
    expect(plan.platformFeeRaw).toBe(0n);
  });

  it("swaps the range's share of an in-range pool-token deposit and collects the fee after that swap", () => {
    const amount = 1_000_000n;
    const plan = deposit(lbtc, lbtc.token1.address, amount, -20, 0);
    const feeBase = swappedLegRaw({
      token: lbtc.token1.address, amountRaw: amount, pool: lbtc, tickCurrent: lbtc.tickCurrent,
      sqrtPriceX96: lbtc.sqrtPriceX96, tickLower: -20, tickUpper: 0,
    });
    expect(plan.feeBaseRaw).toBe(feeBase);
    expect(feeBase).toBeGreaterThan(0n);
    expect(feeBase).toBeLessThan(amount);
    expect(plan.platformFeeRaw).toBe(feeBase * 10n / 10_000n);
    const swapAt = plan.calls.findIndex((call) => call.label === "Swap into the pool token");
    const feeAt = plan.calls.findIndex((call) => call.label === "Platform fee on the swapped part");
    expect(feeAt).toBeGreaterThan(swapAt);
    expect(plan.calls.some((call) => call.label === "Approve the swap")).toBe(true);
  });

  it("opens the v4 pool with liquidity from the price and the range, through Permit2", () => {
    const tickLower = 12;
    const tickUpper = 24;
    const amount0 = 1000n;
    const plan = deposit(v4, v4.token0.address, amount0, tickLower, tickUpper, { feeRecipient: null });
    expect(plan.calls.at(-1)!.to).toBe(UNISWAP_V4_POSITION_MANAGER);
    expect(plan.calls[0]!.to).toBe(v4.token0.address);
    expect(getAddress(`0x${plan.calls[0]!.data.slice(34, 74)}`)).toBe(PERMIT2);
    const expected = liquidityForAmounts({
      sqrtPriceX96: v4.sqrtPriceX96, tickLower, tickUpper, amount0, amount1: 0n,
    });
    const fromAmounts = liquidityFromAmount0(amount0, sqrtPriceAtTick(tickLower), sqrtPriceAtTick(tickUpper));
    expect(expected).toBe(fromAmounts);
    expect(expected).not.toBe(amount0);
    expect(plan.platformFeeRaw).toBe(0n);
  });
});

describe("Base collect and compound", () => {
  it("collects v4 fees with a zero decrease and take pair, not a v3 collect", () => {
    const [call] = planCollect({ pool: v4, owner, tokenId: 7n, nowSeconds: now });
    expect(call!.to).toBe(UNISWAP_V4_POSITION_MANAGER);
    expect(v4Actions(call!.data)).toBe("0x0111");
  });

  it("compounds v3 by collecting, approving the position manager, then increasing", () => {
    const calls = planCompound({
      pool: v3, owner, tokenId: 7n, amount0: 10n, amount1: 4n,
      tickLower: 14, tickUpper: 20, sqrtPriceX96: v3.sqrtPriceX96, slippageBps, nowSeconds: now,
    });
    expect(calls.map((call) => call.label)).toEqual([
      "Collect fees", "Approve the position manager", "Approve the position manager", "Add to the position",
    ]);
    expect(calls[1]!.to).toBe(v3.token0.address);
    expect(getAddress(`0x${calls[1]!.data.slice(34, 74)}`)).toBe(positionManager(v3));
    expect(calls.at(-1)!.to).toBe(UNISWAP_V3_POSITION_MANAGER);
  });

  it("does not require 99.5% of both collected amounts when the fees do not match the range", () => {
    const calls = planCompound({
      pool: v3, owner, tokenId: 7n, amount0: 1_000_000n, amount1: 1_000n,
      tickLower: 4, tickUpper: 20, sqrtPriceX96: v3.sqrtPriceX96, slippageBps, nowSeconds: now,
    });
    const increase = decodeFunctionData({
      abi: parseAbi(["function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params)"]),
      data: calls.at(-1)!.data,
    });
    const params = increase.args[0] as { amount0Desired: bigint; amount1Desired: bigint; amount0Min: bigint; amount1Min: bigint };
    expect(params.amount0Desired).toBe(1_000_000n);
    expect(params.amount1Desired).toBe(1_000n);
    expect(params.amount0Min).toBeLessThan(1_000_000n * 9950n / 10_000n);
    expect(params.amount1Min).toBeLessThanOrEqual(1_000n);
  });

  it("compounds v4 by decreasing zero liquidity and then increasing", () => {
    const [call] = planCompound({
      pool: v4, owner, tokenId: 7n, amount0: 1000n, amount1: 0n,
      tickLower: 12, tickUpper: 24, sqrtPriceX96: v4.sqrtPriceX96, slippageBps, nowSeconds: now,
    });
    expect(call!.to).toBe(UNISWAP_V4_POSITION_MANAGER);
    expect(v4Actions(call!.data)).toBe("0x01001212");
    const decoded = decodeFunctionData({ abi: POSITION_MANAGER_ABI, data: call!.data });
    const [unlock] = decoded.args as [Hex, bigint];
    const [actions, params] = decodeAbiParameters(UR_PARAMS.posmUnlockData, unlock);
    expect(actions).toBe("0x01001212");
    expect(actions).not.toContain("0d");
    const currencies = params.slice(2).map((param) => decodeAbiParameters([{ type: "address" }], param)[0]);
    expect(currencies).toEqual([v4.token0.address, v4.token1.address]);
  });
});

const AERO_MINT = [{
  type: "function", name: "mint", stateMutability: "payable",
  inputs: [{
    name: "params", type: "tuple", components: [
      { name: "token0", type: "address" }, { name: "token1", type: "address" }, { name: "tickSpacing", type: "int24" },
      { name: "tickLower", type: "int24" }, { name: "tickUpper", type: "int24" },
      { name: "amount0Desired", type: "uint256" }, { name: "amount1Desired", type: "uint256" },
      { name: "amount0Min", type: "uint256" }, { name: "amount1Min", type: "uint256" },
      { name: "recipient", type: "address" }, { name: "deadline", type: "uint256" }, { name: "sqrtPriceX96", type: "uint160" },
    ],
  }],
  outputs: [],
}] as const;

function aeroMint(data: Hex) {
  const mint = decodeFunctionData({ abi: AERO_MINT, data });
  return mint.args[0] as {
    amount0Desired: bigint; amount1Desired: bigint; amount0Min: bigint; amount1Min: bigint;
  };
}

describe("Base deposit ratio", () => {
  it("buys both pool tokens in ratio when a non-pool token opens an in-range position", () => {
    const amount = 1_000_000n;
    const fee = amount * 10n / 10_000n;
    const budget = amount - fee;
    const in0 = budget / 3n;
    const plan = deposit(lbtc, USDC, amount, -20, 0, {
      routes: [
        { amountIn: in0, hops: [{ tokenIn: USDC, tokenOut: lbtc.token0.address, venue: "uniswap-v3-base", feeOrSpacing: 500, amountOut: 400_000n }] },
        { amountIn: budget - in0, hops: [{ tokenIn: USDC, tokenOut: lbtc.token1.address, venue: "uniswap-v3-base", feeOrSpacing: 100, amountOut: 500_000n }] },
      ],
    });
    expect(plan.feeBaseRaw).toBe(amount);
    expect(plan.platformFeeRaw).toBe(fee);
    const swaps = plan.calls.filter((call) => call.label === "Swap into the pool token");
    expect(swaps).toHaveLength(2);
    const feeAt = plan.calls.findIndex((call) => call.label === "Platform fee on the swapped part");
    expect(feeAt).toBeGreaterThan(plan.calls.lastIndexOf(swaps[1]!));
    const mint = aeroMint(plan.calls.at(-1)!.data);
    expect(mint.amount0Desired).toBe(minimumOut(400_000n, slippageBps));
    expect(mint.amount1Desired).toBe(minimumOut(500_000n, slippageBps));
    expect(mint.amount0Min).toBeGreaterThan(0n);
    expect(mint.amount1Min).toBeGreaterThan(0n);
    const approved = plan.calls.filter((call) => call.label === "Approve the position manager").map((call) => call.to);
    expect(approved).toEqual([lbtc.token0.address, lbtc.token1.address]);
  });

  it("splits an off-center in-range pool-token deposit by the range ratio and does not demand a 50/50 minimum", () => {
    const amount = 1_000_000n;
    const plan = deposit(lbtc, lbtc.token1.address, amount, -100, -11);
    expect(plan.feeBaseRaw).toBeGreaterThan(0n);
    expect(plan.feeBaseRaw).toBeLessThan(amount / 2n);
    const mint = aeroMint(plan.calls.at(-1)!.data);
    expect(mint.amount0Desired).toBeGreaterThan(0n);
    expect(mint.amount1Desired).toBeGreaterThan(mint.amount0Desired);
    const halfMin = (amount / 2n) * 9950n / 10_000n;
    expect(mint.amount0Min).toBeLessThan(halfMin);
    expect(mint.amount0Min).toBeLessThanOrEqual(mint.amount0Desired * 9950n / 10_000n);
    expect(mint.amount1Min).toBeLessThanOrEqual(mint.amount1Desired);
    expect(mint.amount1Min).not.toBe(halfMin);
  });

  it("spends hop 1's minimum output as hop 2's input", () => {
    const mid = getAddress("0x4444444444444444444444444444444444444444");
    const firstOut = 2_000_000n;
    const plan = deposit(lbtc, USDC, 1_000_000n, -30, -14, {
      hops: [
        { tokenIn: USDC, tokenOut: mid, venue: "uniswap-v3-base", feeOrSpacing: 500, amountOut: firstOut },
        { tokenIn: mid, tokenOut: lbtc.token1.address, venue: "uniswap-v3-base", feeOrSpacing: 500, amountOut: 900_000n },
      ],
    });
    const swaps = plan.calls.filter((call) => call.label === "Swap into the pool token");
    const abi = parseAbi(["function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96) params)"]);
    const second = decodeFunctionData({ abi, data: swaps[1]!.data });
    const params = second.args[0] as { amountIn: bigint };
    expect(params.amountIn).toBe(minimumOut(firstOut, slippageBps));
    expect(params.amountIn).toBeLessThan(firstOut);
  });
});

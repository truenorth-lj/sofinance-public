import { decodeFunctionData, parseAbi } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const quotedAmounts: bigint[] = [];
vi.mock("./pool-state", () => ({
  basePublicClient: () => ({
    call: async ({ data }: { data: `0x${string}` }) => {
      const decoded = decodeFunctionData({
        abi: parseAbi(["function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)"]),
        data,
      });
      const params = decoded.args[0] as { amountIn: bigint };
      quotedAmounts.push(params.amountIn);
      const out = (1_000_000n).toString(16).padStart(64, "0");
      return { data: `0x${out}` };
    },
  }),
}));

import { USDT, basePoolById, minimumOut } from "@sofinance/engine/protocols/base-cl";
import { quoteDepositHops } from "./route";

const dai = basePoolById("0xc18f50d6a832f12f6dcaaeee8d0c87a65b96787e")!;

beforeEach(() => { quotedAmounts.length = 0; });

describe("quoteDepositHops", () => {
  it("quotes hop 2 against hop 1's slippage floor", async () => {
    const hops = await quoteDepositHops(dai, USDT, 4_000_000n, dai.token0.address, 50);
    expect(hops).toHaveLength(2);
    expect(hops[0]!.tokenOut).toBe(hops[1]!.tokenIn);
    expect(quotedAmounts[0]).toBe(4_000_000n);
    expect(quotedAmounts[1]).toBe(minimumOut(hops[0]!.amountOut, 50));
    expect(quotedAmounts[1]).toBeLessThan(hops[0]!.amountOut);
  });
});

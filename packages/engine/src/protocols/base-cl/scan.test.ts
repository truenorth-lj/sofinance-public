import { getAddress, type Address } from "viem";
import { describe, expect, it } from "vitest";
import { basePoolById } from "./catalog";
import { scanVenuePositions } from "./scan";

const pool = basePoolById("0x119e84276578b845bee46a85be30924b7739c151dadaad4f42d6f5869f60a6a3")!;
const owner = getAddress("0x2222222222222222222222222222222222222222");
const Q128 = 1n << 128n;

describe("Uniswap v4 Base position scan", () => {
  it("reads the position's real ticks, liquidity and uncollected fees", async () => {
    const info = (24n << 32n) | (12n << 8n);
    const client = {
      readContract: async ({ functionName }: { functionName: string }) => {
        if (functionName === "balanceOf") return 1n;
        if (functionName === "tokenOfOwnerByIndex") return 7n;
        if (functionName === "getPoolAndPositionInfo") {
          return [{
            currency0: pool.token0.address, currency1: pool.token1.address, fee: pool.feePips,
            tickSpacing: pool.tickSpacing, hooks: "0x0000000000000000000000000000000000000000" as Address,
          }, info] as const;
        }
        if (functionName === "getPositionInfo") return [Q128, 0n, 0n] as const;
        if (functionName === "getFeeGrowthInside") return [5n, 9n] as const;
        throw new Error(functionName);
      },
    };
    const rows = await scanVenuePositions("uniswap-v4-base", owner, client as never);
    expect(rows).toEqual([{
      tokenId: "7", owner, poolId: pool.poolId, tickLower: 12, tickUpper: 24,
      liquidity: Q128.toString(), owed0: "5", owed1: "9",
    }]);
    expect(rows[0]?.tickLower).not.toBe(pool.tickCurrent - pool.tickSpacing);
    expect(rows[0]?.owed0).not.toBe("0");
  });
});

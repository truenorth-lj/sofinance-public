import { encodeFunctionResult, getAddress, parseAbi, type Address } from "viem";
import { describe, expect, it } from "vitest";
import { AERODROME_POSITION_MANAGER, UNISWAP_V3_POSITION_MANAGER } from "./addresses";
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

const COLLECT = parseAbi([
  "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) returns (uint256 amount0, uint256 amount1)",
]);

function npmClient(pool: ReturnType<typeof basePoolById> & object, owed0: bigint, owed1: bigint) {
  return {
    readContract: async ({ functionName }: { functionName: string }) => {
      if (functionName === "balanceOf") return 1n;
      if (functionName === "tokenOfOwnerByIndex") return 9n;
      if (functionName === "positions") {
        return [0n, owner, pool.token0.address, pool.token1.address, 100, pool.tickCurrent - 8, pool.tickCurrent + 8, 1000n, 0n, 0n, 0n, 0n] as const;
      }
      throw new Error(functionName);
    },
    call: async ({ account, to }: { account?: Address; to: Address }) => {
      expect(account).toBe(owner);
      expect(to === AERODROME_POSITION_MANAGER || to === UNISWAP_V3_POSITION_MANAGER).toBe(true);
      return { data: encodeFunctionResult({ abi: COLLECT, functionName: "collect", result: [owed0, owed1] }) };
    },
  };
}

describe("v3 and Aerodrome uncollected fees", () => {
  it("reads Aerodrome fees from a collect static call when tokensOwed is still zero", async () => {
    const aero = basePoolById("0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6")!;
    const rows = await scanVenuePositions("aerodrome-slipstream", owner, npmClient(aero, 321n, 654n) as never);
    expect(rows[0]).toMatchObject({ poolId: aero.poolId, owed0: "321", owed1: "654" });
  });

  it("reads Uniswap v3 fees from a collect static call when tokensOwed is still zero", async () => {
    const v3 = basePoolById("0xd56da2b74ba826f19015e6b7dd9dae1903e85da1")!;
    const rows = await scanVenuePositions("uniswap-v3-base", owner, npmClient(v3, 11n, 22n) as never);
    expect(rows[0]).toMatchObject({ poolId: v3.poolId, owed0: "11", owed1: "22" });
  });
});

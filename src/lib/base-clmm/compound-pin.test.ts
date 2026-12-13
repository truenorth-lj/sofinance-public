import { decodeFunctionData, encodeFunctionResult, getAddress, parseAbi, type Address } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { basePoolById, readVenuePosition, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import { aerodromeSlipstreamDescriptor } from "@/lib/dex/aerodrome-slipstream/descriptor";
import { uniswapV3BaseDescriptor } from "@/lib/dex/uniswap-v3-base/descriptor";
import { positionKey } from "@/lib/unified-positions/model";
import { createBaseClmmAdapter } from "./adapter";
import { setBasePoolStateReader } from "./pool-state";

const owner = getAddress("0x2222222222222222222222222222222222222222");
const COLLECT = parseAbi([
  "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) returns (uint256 amount0, uint256 amount1)",
]);
const INCREASE = parseAbi([
  "function increaseLiquidity((uint256 tokenId, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params)",
]);

afterEach(() => { setBasePoolStateReader(null); });

describe("pinned compound plan", () => {
  it.each([
    ["uniswap-v3-base", "0xd56da2b74ba826f19015e6b7dd9dae1903e85da1", uniswapV3BaseDescriptor, 4, 20],
    ["aerodrome-slipstream", "0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6", aerodromeSlipstreamDescriptor, -20, 0],
  ] as const)("keeps the %s collect amounts after the on-chain fees drop to zero", async (venue, poolId, descriptor, tickLower, tickUpper) => {
    const pool = basePoolById(poolId)!;
    let collects = 0;
    let prices = 0;
    setBasePoolStateReader(async (item) => {
      prices += 1;
      if (prices > 1) throw new Error("live price was read again");
      return { tick: item.tickCurrent, sqrtPriceX96: item.sqrtPriceX96 };
    });
    const client = {
      readContract: async ({ functionName }: { functionName: string }) => {
        if (functionName === "ownerOf") return owner;
        if (functionName === "positions") {
          return [0n, owner, pool.token0.address, pool.token1.address, pool.feePips, tickLower, tickUpper, 1000n, 0n, 0n, 0n, 0n] as const;
        }
        throw new Error(functionName);
      },
      call: async ({ account }: { account?: Address }) => {
        collects += 1;
        expect(account).toBe(owner);
        const owed0 = collects === 1 ? 1_000_000n : 0n;
        const owed1 = collects === 1 ? 1_000n : 0n;
        return { data: encodeFunctionResult({ abi: COLLECT, functionName: "collect", result: [owed0, owed1] }) };
      },
    };
    const adapter = createBaseClmmAdapter(descriptor, {
      listHoldings: async () => [],
      readHolding: async (tokenId) => readVenuePosition(venue as BaseVenueId, BigInt(tokenId), client as never),
    });
    const key = positionKey(descriptor.id, "9");
    const first = await adapter.prepareCompound(key, owner, { step: 1, priorSignatures: [] });
    expect(first).toMatchObject({ step: 1, of: 4, done: false, label: "Collect fees" });
    const pinned = JSON.parse(Buffer.from(first.planToken ?? "", "base64url").toString("utf8")) as {
      kind: string; amount0: string; amount1: string; sqrt: string; tick: number; lower: number; upper: number;
    };
    expect(pinned).toMatchObject({
      kind: "compound", amount0: "1000000", amount1: "1000", sqrt: pool.sqrtPriceX96.toString(), tick: pool.tickCurrent,
      lower: tickLower, upper: tickUpper,
    });
    expect(collects).toBe(1);
    expect(prices).toBe(1);

    await expect(adapter.prepareCompound(key, owner, { step: 2, priorSignatures: ["0x1"] })).rejects.toMatchObject({
      code: "INVALID_REQUEST", message: "This compound changed while it was being signed. Start again.",
    });
    expect(collects).toBe(1);

    const labels = [first.label];
    let token = first.planToken!;
    for (const step of [2, 3, 4]) {
      const next = await adapter.prepareCompound(key, owner, { step, priorSignatures: ["0x1"], planToken: token });
      expect(next.planToken).toBe(token);
      expect(next.step).toBe(step);
      expect(next.of).toBe(4);
      expect(next.done).toBe(step === 4);
      labels.push(next.label);
      token = next.planToken!;
      if (step === 4) {
        const decoded = decodeFunctionData({ abi: INCREASE, data: next.prepared.kind === "evm-tx" ? next.prepared.data : "0x" });
        const params = decoded.args[0] as { amount0Desired: bigint; amount1Desired: bigint };
        expect(params.amount0Desired).toBe(1_000_000n);
        expect(params.amount1Desired).toBe(1_000n);
      }
    }
    expect(labels).toEqual(["Collect fees", "Approve the position manager", "Approve the position manager", "Add to the position"]);
    expect(collects).toBe(1);
    expect(prices).toBe(1);
  });
});

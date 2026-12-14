import { describe, expect, it } from "vitest";
import type { PublicClient } from "viem";
import { blockAtOrBefore } from "./chain";

/** A chain with one block every 0.2 s (Base today), served through getBlock only. */
function fakeClient(head: bigint, headTimestamp: number): PublicClient {
  const stamp = (n: bigint) => headTimestamp - Math.floor(Number(head - n) / 5);
  return {
    getBlock: async (args?: { blockNumber?: bigint }) => {
      const number = args?.blockNumber ?? head;
      return { number, timestamp: BigInt(stamp(number)) };
    },
  } as unknown as PublicClient;
}

describe("blockAtOrBefore", () => {
  const head = 70_000_000n;
  const headTimestamp = 1_797_000_000;
  const client = fakeClient(head, headTimestamp);
  const stamp = async (n: bigint) => Number((await client.getBlock({ blockNumber: n })).timestamp);

  it.each([1, 3_600, 86_400, 30 * 86_400])("returns the last block at or before a target %i s back", async (back) => {
    const target = headTimestamp - back;
    const block = await blockAtOrBefore(client, target);
    expect(await stamp(block)).toBeLessThanOrEqual(target);
    expect(await stamp(block + 1n)).toBeGreaterThan(target);
  });

  it("returns the head when the target is not behind it", async () => {
    expect(await blockAtOrBefore(client, headTimestamp + 100)).toBe(head);
  });
});

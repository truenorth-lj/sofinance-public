import { encodeFunctionResult } from "viem";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { US_STOCK_LP_MESSAGE } from "@/lib/base-stock/geoblock";
import { STOCK_HOURS_HOOK } from "@/lib/base-stock/stock-hours-hook";
import { stateViewAbi } from "@/lib/base-stock/swap-fee";
import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import { POST } from "./route";

const SLOT = encodeFunctionResult({
  abi: stateViewAbi,
  functionName: "getSlot0",
  result: [79163455037751263666615086351n, -17, 0, 10000],
});
let restoreReplay = () => {};
beforeEach(() => {
  restoreReplay = setFetchReplay(async () => Response.json({ jsonrpc: "2.0", id: 1, result: SLOT }));
});
afterEach(() => restoreReplay());

const body = {
  chainId: 84532,
  poolId: STOCK_HOURS_HOOK.poolId,
  recipient: "0x1111111111111111111111111111111111111111",
  amount0: "1000000000000000000",
  amount1: "1000000000000000000",
  tickLower: -60,
  tickUpper: 60,
};

function call(init: { country?: string } = {}) {
  return POST(new Request("http://localhost/api/base-stock/tx", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(init.country ? { "x-vercel-ip-country": init.country } : {}),
    },
    body: JSON.stringify(body),
  }));
}

describe("POST /api/base-stock/tx", () => {
  it("returns the unsigned Stock Hours Hook transaction", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    const json = await response.json() as { chainId: number; signable: boolean; value: string; to: string; data: string; priceTick: number };
    expect(json.chainId).toBe(84532);
    expect(json.signable).toBe(true);
    expect(json.priceTick).toBe(-17);
    expect(json.value).toBe("0");
    expect(json.to.toLowerCase()).toBe("0x4b2c77d209d3405f41a037ec6c77f7f5b8e2ca80");
    expect(json.data.startsWith("0x")).toBe(true);
  });

  it("refuses Base mainnet instead of returning calldata", async () => {
    const response = await POST(new Request("http://localhost/api/base-stock/tx", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chainId: 8453,
        poolId: `0x${"ab".repeat(32)}`,
        recipient: "0x1111111111111111111111111111111111111111",
        amount0: "1",
        amount1: "1",
        tokenAddress: "0xb20000000000000000000078ee7ce2fe4908108c",
        quoteAddress: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
        feeTierPct: 0.3,
      }),
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Base mainnet transactions are not built. Use the Stock Hours Hook pool on Base Sepolia." });
  });

  it("refuses a US-geolocated request before building a transaction", async () => {
    const response = await call({ country: "US" });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: US_STOCK_LP_MESSAGE });
  });
});

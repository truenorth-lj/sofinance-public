import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
import { POST } from "@/app/api/mcp/route";
import { STOCK_HOURS_HOOK } from "@/lib/base-stock/stock-hours-hook";
import { US_STOCK_LP_MESSAGE } from "@/lib/base-stock/geoblock";
import { buildAddLiquidityTx } from "./base-stock";

const input = {
  chainId: 84532 as const,
  poolId: STOCK_HOURS_HOOK.poolId,
  recipient: "0x0000000000000000000000000000000000000001",
  amount0: "1000000000000000000",
  amount1: "1000000000000000000",
  tickLower: -60,
  tickUpper: 60,
};

describe("build_add_liquidity_tx", () => {
  it("refuses a US country and still builds when the country is unknown", () => {
    expect(() => buildAddLiquidityTx(input, { country: "US" })).toThrow(US_STOCK_LP_MESSAGE);
    expect(buildAddLiquidityTx(input).signable).toBe(true);
  });

  it("refuses the HTTP tool when the edge country header is US", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "build_add_liquidity_tx", arguments: input } });
    const blocked = await POST(new NextRequest("http://localhost/api/mcp", {
      method: "POST", headers: { "content-type": "application/json", "x-vercel-ip-country": "US" }, body,
    }));
    const blockedJson = await blocked.json();
    expect(blockedJson.result.isError).toBe(true);
    expect(blockedJson.result.content[0].text).toContain("United States");

    const allowed = await POST(new NextRequest("http://localhost/api/mcp", {
      method: "POST", headers: { "content-type": "application/json", "x-vercel-ip-country": "TW" }, body,
    }));
    const allowedJson = await allowed.json();
    expect(allowedJson.result.isError).toBeUndefined();
    expect(allowedJson.result.content[0].text).toContain("\"signable\": true");
  });
});

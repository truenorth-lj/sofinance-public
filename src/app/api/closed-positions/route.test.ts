import { PublicKey } from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSED_POSITIONS_REQUESTS_PER_IP_PER_MINUTE, resetPositionClosedRateLimit } from "@/lib/portfolio/position-closed-rate-limit";

const database = vi.hoisted(() => vi.fn(() => { throw new Error("no database"); }));
const rpc = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@/lib/rwa-database", () => ({ getRwaDatabase: database }));
vi.mock("@sofinance/engine/rpc", () => ({ rpcConnection: rpc }));

import { POST } from "./route";

const wallet = PublicKey.unique().toBase58();

async function call(ip = "203.0.113.40") {
  const response = await POST(new Request("http://localhost/api/closed-positions", {
    method: "POST", headers: { "Content-Type": "application/json", "x-real-ip": ip },
    body: JSON.stringify({ wallet }),
  }));
  return { status: response.status, json: await response.json() as Record<string, unknown>, retry: response.headers.get("Retry-After") };
}

beforeEach(() => {
  resetPositionClosedRateLimit();
  database.mockClear();
  rpc.mockClear();
});

describe("POST /api/closed-positions", () => {
  it("stops the scan, including its RPC, once an IP is over the limit", async () => {
    for (let n = 0; n < CLOSED_POSITIONS_REQUESTS_PER_IP_PER_MINUTE; n += 1) {
      expect(await call()).toMatchObject({ status: 200, json: { closedPositions: [] } });
    }
    expect(database).toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    database.mockClear();
    const limited = await call();
    expect(limited).toMatchObject({
      status: 429, json: { error: "Too many requests. Please wait a minute." }, retry: "60",
    });
    expect(database).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect((await call("203.0.113.41")).status).toBe(200);
  });
});

import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@sofinance/engine/rpc", () => ({ rpcConnection: () => ({}) }));
vi.mock("@/lib/cleanup-fresh-blockhash", () => ({ refreshCleanupBatchBlockhash: mocks.refresh }));
vi.mock("@/lib/api-response", () => ({ apiError: () => Response.json({ error: "Refresh failed" }, { status: 400 }) }));
import { Keypair } from "@solana/web3.js";
import { POST } from "./route";

const wallet = Keypair.generate().publicKey.toBase58();
const request = (body: unknown) => new Request("http://localhost/api/compound-cleanup-refresh", { method: "POST", body: JSON.stringify(body) });
beforeEach(() => vi.resetAllMocks());

it("returns the restamped batch from the refresh helper", async () => {
  const transactions = [{ summary: { wallet }, permit: "p", unsignedTransaction: "dHg=" }];
  mocks.refresh.mockResolvedValue({ wallet, alreadyClosed: [], transactions, blockhashFetchedAt: 1 });
  const response = await POST(request({ wallet, alreadyClosed: [], transactions }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ wallet, blockhashFetchedAt: 1 });
  expect(mocks.refresh).toHaveBeenCalledOnce();
});

it("rejects an invalid wallet before refreshing", async () => {
  expect((await POST(request({ wallet: "invalid", transactions: [] }))).status).toBe(400);
  expect(mocks.refresh).not.toHaveBeenCalled();
});

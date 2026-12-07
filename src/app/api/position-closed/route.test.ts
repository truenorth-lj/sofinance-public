import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VENUE_PROGRAM_IDS } from "@/lib/dex/venue-programs";
import { POSITION_CLOSED_REQUESTS_PER_IP_PER_MINUTE, POSITION_CLOSED_REQUESTS_PER_WALLET_PER_MINUTE, resetPositionClosedRateLimit } from "@/lib/portfolio/position-closed-rate-limit";

const { readTarget, record, connection } = vi.hoisted(() => ({
  readTarget: vi.fn(),
  record: vi.fn(async () => "recorded" as const),
  connection: { getTransaction: vi.fn(), getAccountInfo: vi.fn() },
}));

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", () => ({ rpcConnection: () => connection }));
vi.mock("@/lib/portfolio/update-position-tracking", () => ({
  readPositionCloseTarget: readTarget,
  recordVerifiedClose: record,
}));

import { POST } from "./route";

const wallet = PublicKey.unique();
const other = PublicKey.unique();
const mint = PublicKey.unique();
const account = PublicKey.unique();
const program = new PublicKey(VENUE_PROGRAM_IDS["raydium-clmm"]);
const WALLET = wallet.toBase58();
const MINT = mint.toBase58();
const ACCOUNT = account.toBase58();
const PROGRAM = program.toBase58();
const SIG = bs58.encode(Buffer.alloc(64, 7));
const BLOCK_TIME = 1_600_000_000;
const disc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);

function rawTx(signer: PublicKey = wallet, programId: PublicKey = program, data: Buffer = disc("close_position")) {
  return {
    blockTime: BLOCK_TIME,
    meta: { err: null, loadedAddresses: null, innerInstructions: [] },
    transaction: { message: {
      staticAccountKeys: [signer, mint, account, programId].map((key) => key.toBase58()),
      header: { numRequiredSignatures: 1 },
      compiledInstructions: [{ programIdIndex: 3, accountKeyIndexes: [0, 2, 1], data }],
    } },
  };
}

function openPosition(liquidity: bigint) {
  const data = Buffer.alloc(281);
  Buffer.from("466f967ee60f1975", "hex").copy(data);
  data.writeBigUInt64LE(liquidity, 81);
  return { owner: program, data };
}

async function call(payload: unknown, ip = "203.0.113.10") {
  const response = await POST(new Request("http://localhost/api/position-closed", {
    method: "POST", headers: { "Content-Type": "application/json", "x-real-ip": ip },
    body: JSON.stringify(payload),
  }));
  return { status: response.status, json: await response.json() as Record<string, unknown>, retry: response.headers.get("Retry-After") };
}

const body = (extra: Record<string, unknown> = {}) => ({ positionMint: MINT, wallet: WALLET, signature: SIG, ...extra });

beforeEach(() => {
  resetPositionClosedRateLimit();
  readTarget.mockReset();
  record.mockReset();
  record.mockResolvedValue("recorded");
  connection.getTransaction.mockReset();
  connection.getAccountInfo.mockReset();
  readTarget.mockResolvedValue({ wallet: WALLET, programId: PROGRAM, positionAccount: ACCOUNT, closedAt: null });
  connection.getTransaction.mockResolvedValue(rawTx());
  connection.getAccountInfo.mockResolvedValue(null);
});

describe("POST /api/position-closed", () => {
  it("records the transaction block time when the account is gone", async () => {
    expect(await call(body())).toEqual({ status: 200, json: { ok: true }, retry: null });
    expect(record).toHaveBeenCalledWith(MINT, new Date(BLOCK_TIME * 1000), WALLET);
    expect(connection.getTransaction).toHaveBeenCalledWith(SIG, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
    expect(connection.getAccountInfo).toHaveBeenCalledWith(account, "finalized");
  });

  it("rejects a bad signature before reading the position account", async () => {
    connection.getTransaction.mockResolvedValue(null);
    expect(await call(body())).toEqual({ status: 400, json: { error: "Transaction is not finalized" }, retry: null });
    connection.getTransaction.mockResolvedValue({ ...rawTx(), meta: { err: { InstructionError: [0, "Custom"] } } });
    expect(await call(body())).toEqual({ status: 400, json: { error: "Transaction is not finalized" }, retry: null });
    expect(connection.getAccountInfo).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it("rejects a transaction signed by a different wallet", async () => {
    connection.getTransaction.mockResolvedValue(rawTx(other));
    expect(await call(body())).toEqual({ status: 400, json: { error: "Transaction was not signed by this position's owner" }, retry: null });
    expect(record).not.toHaveBeenCalled();
  });

  it("rejects a transaction that does not call this venue program", async () => {
    connection.getTransaction.mockResolvedValue(rawTx(wallet, other));
    expect(await call(body())).toEqual({ status: 400, json: { error: "Transaction does not close this position" }, retry: null });
    expect(record).not.toHaveBeenCalled();
  });

  it("rejects a touch-only instruction, junk bytes, and a replayed open or add", async () => {
    for (const data of [disc("increase_liquidity"), Buffer.alloc(8), disc("open_position"), disc("open_position_v2")]) {
      connection.getTransaction.mockResolvedValue(rawTx(wallet, program, data));
      expect(await call(body())).toEqual({ status: 400, json: { error: "Transaction does not close this position" }, retry: null });
    }
    expect(record).not.toHaveBeenCalled();
  });

  it("rejects a co-signer who is not the position owner", async () => {
    connection.getTransaction.mockResolvedValue({
      blockTime: BLOCK_TIME,
      meta: { err: null, loadedAddresses: null, innerInstructions: [] },
      transaction: { message: {
        staticAccountKeys: [wallet, other, mint, account, program].map((key) => key.toBase58()),
        header: { numRequiredSignatures: 2 },
        compiledInstructions: [{ programIdIndex: 4, accountKeyIndexes: [1, 3, 2], data: disc("close_position") }],
      } },
    });
    expect(await call(body())).toEqual({ status: 400, json: { error: "Transaction was not signed by this position's owner" }, retry: null });
    expect(record).not.toHaveBeenCalled();
  });

  it("rejects a position account that still exists, including zero liquidity", async () => {
    connection.getAccountInfo.mockResolvedValue(openPosition(5n));
    expect(await call(body())).toEqual({ status: 400, json: { error: "Position is still open" }, retry: null });
    connection.getAccountInfo.mockResolvedValue(openPosition(0n));
    expect(await call(body())).toEqual({ status: 400, json: { error: "Position is still open" }, retry: null });
    expect(record).not.toHaveBeenCalled();
  });

  it("does not write when the history row already names a different wallet", async () => {
    readTarget.mockResolvedValue({ wallet: other.toBase58(), programId: PROGRAM, positionAccount: ACCOUNT, closedAt: null });
    expect(await call(body())).toEqual({ status: 409, json: { error: "Position belongs to a different wallet" }, retry: null });
    expect(connection.getTransaction).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it("rate limits per IP and, after the signer matches, per wallet", async () => {
    for (let n = 0; n < POSITION_CLOSED_REQUESTS_PER_IP_PER_MINUTE; n += 1) {
      expect((await call({ positionMint: "nope" }, "203.0.113.20")).status).toBe(400);
    }
    const limited = await call({ positionMint: "nope" }, "203.0.113.20");
    expect(limited.status).toBe(429);
    expect(limited.retry).toBe("60");
    expect(connection.getTransaction).not.toHaveBeenCalled();

    resetPositionClosedRateLimit();
    connection.getAccountInfo.mockResolvedValue(openPosition(5n));
    for (let n = 0; n < POSITION_CLOSED_REQUESTS_PER_WALLET_PER_MINUTE; n += 1) {
      expect((await call(body(), `203.0.113.${30 + n}`)).json).toEqual({ error: "Position is still open" });
    }
    expect((await call(body(), "203.0.113.40")).status).toBe(429);
    expect(record).not.toHaveBeenCalled();
  });
});

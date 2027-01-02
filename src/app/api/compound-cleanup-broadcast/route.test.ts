import { beforeEach, expect, it, vi } from "vitest";
import { Keypair, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createCloseAccountInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
import type { CompoundRecoverySummary } from "@sofinance/engine/compound-recovery-types";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ send: vi.fn(), height: vi.fn(), simulate: vi.fn(), statuses: vi.fn() }));
vi.mock("@sofinance/engine/rpc", () => ({ rpcConnection: () => ({ getBlockHeight: mocks.height, sendRawTransaction: mocks.send,
  getSignatureStatuses: mocks.statuses }) }));
vi.mock("@sofinance/engine/config/server-env", () => ({ getSigningSecret: () => "batch-test-secret", getSigningSecrets: () => ["batch-test-secret"] }));
vi.mock("@/lib/compound-cleanup-batch", async original => ({ ...await original<typeof import("@/lib/compound-cleanup-batch")>(), simulateAndVerifyCleanupBatch: mocks.simulate }));
vi.mock("@/lib/api-response", () => ({ apiError: (_error: unknown, _message: string, _status: number, details?: object) =>
  Response.json({ error: "Broadcast failed", ...details }, { status: 400 }) }));
import { issueCleanupBatchPermit } from "@/lib/compound-cleanup-batch";
import { issueCleanupRebroadcastPermit } from "@/lib/cleanup-rebroadcast-permit";
import { issueCompoundPermit } from "@/lib/compound-permit";
import { POST } from "./route";
async function fixture() {
  const signer = Keypair.generate(), wallet = signer.publicKey.toBase58(), seed = "broadcast_batch", mint = Keypair.generate().publicKey;
  const source = await PublicKey.createWithSeed(signer.publicKey, seed, TOKEN_PROGRAM_ID), blockhash = Keypair.generate().publicKey.toBase58();
  const transaction = new VersionedTransaction(new TransactionMessage({ payerKey: signer.publicKey, recentBlockhash: blockhash,
    instructions: [createCloseAccountInstruction(source, signer.publicKey, signer.publicKey)] }).compileToV0Message());
  transaction.sign([signer]);
  const summary: CompoundRecoverySummary = { operation: "recovery", simulated: true, wallet, compoundAccounts: [{ seed, address: source.toBase58(),
    mint: mint.toBase58(), program: TOKEN_PROGRAM_ID.toBase58(), space: 165, rentLamports: 2039280, sourceLamports: 2039280,
    amount: "0", decimals: 6, destination: getAssociatedTokenAddressSync(mint, signer.publicKey).toBase58() }],
    blockhash, lastValidBlockHeight: 100, expiresAt: Date.now() + 30000, sizeBytes: transaction.serialize().length, feeLamports: 5000 };
  const input = { wallet, summary, message: Buffer.from(transaction.message.serialize()).toString("base64") };
  const body = { wallet, summary, permit: issueCleanupBatchPermit("batch-test-secret", input), signedTransaction: Buffer.from(transaction.serialize()).toString("base64") };
  const request = (overrides = {}) => new Request("http://localhost/api/compound-cleanup-broadcast", { method: "POST", body: JSON.stringify({ ...body, ...overrides }) });
  return { request, body, input, transaction };
}
beforeEach(() => { vi.resetAllMocks(); mocks.height.mockResolvedValue(99); mocks.simulate.mockResolvedValue({ unitsConsumed: 1 });
  mocks.statuses.mockResolvedValue({ value: [{ confirmationStatus: "confirmed" }] }); });
it("only sends fully signed permitted transactions after fresh revalidation", async () => {
  const f = await fixture(), signature = bs58.encode(f.transaction.signatures[0]!); mocks.send.mockResolvedValue(signature);
  expect(await (await POST(f.request())).json()).toEqual({ signature,
    rebroadcastPermit: issueCleanupRebroadcastPermit("batch-test-secret", f.body.wallet, signature, 100) });
  expect(mocks.simulate).toHaveBeenCalledWith(expect.objectContaining({ sigVerify: true, summary: expect.objectContaining({ wallet: f.body.wallet }) }));
  expect(mocks.send).toHaveBeenCalledWith(expect.any(Uint8Array), { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
});
it.each(["summary", "permit domain", "signature", "wallet", "message", "expiry"])("rejects %s tampering without broadcasting", async kind => {
  const f = await fixture(); let overrides: object = {};
  if (kind === "summary") overrides = { summary: { ...f.body.summary, feeLamports: 1 } };
  if (kind === "permit domain") overrides = { permit: issueCompoundPermit("batch-test-secret", f.input) };
  if (kind === "wallet") overrides = { wallet: Keypair.generate().publicKey.toBase58() };
  if (kind === "expiry") { mocks.height.mockResolvedValue(101); }
  if (kind === "signature" || kind === "message") {
    if (kind === "signature") f.transaction.signatures[0]![0] = f.transaction.signatures[0]![0]! ^ 1;
    else f.transaction.message.recentBlockhash = Keypair.generate().publicKey.toBase58();
    overrides = { signedTransaction: Buffer.from(f.transaction.serialize()).toString("base64") };
  }
  const response = await POST(f.request(overrides)); expect(response.status).toBe(400); expect(await response.json()).toMatchObject({ sent: false });
  expect(mocks.send).not.toHaveBeenCalled();
});
it("rejects changed sources discovered after the user approval", async () => {
  const f = await fixture(); mocks.simulate.mockRejectedValue(new Error("Cleanup source balance changed"));
  expect(await (await POST(f.request())).json()).toMatchObject({ sent: false }); expect(mocks.send).not.toHaveBeenCalled();
});
it("rechecks expiry after simulation", async () => {
  const f = await fixture(); mocks.height.mockResolvedValueOnce(99).mockResolvedValueOnce(101);
  expect(await (await POST(f.request())).json()).toMatchObject({ sent: false }); expect(mocks.send).not.toHaveBeenCalled();
});
it("keeps one safety simulation on the first send and skips it only after the server recorded that signature", async () => {
  const f = await fixture(), signature = bs58.encode(f.transaction.signatures[0]!); mocks.send.mockResolvedValue(signature);
  const first = await (await POST(f.request())).json();
  expect(first).toEqual({ signature, rebroadcastPermit: issueCleanupRebroadcastPermit("batch-test-secret", f.body.wallet, signature, 100) });
  expect(mocks.simulate).toHaveBeenCalledOnce();
  mocks.simulate.mockClear();
  expect(await (await POST(f.request({ rebroadcast: true, rebroadcastPermit: first.rebroadcastPermit }))).json()).toEqual(first);
  expect(mocks.simulate).not.toHaveBeenCalled();
  expect(mocks.send).toHaveBeenLastCalledWith(expect.any(Uint8Array), { skipPreflight: true, preflightCommitment: "confirmed", maxRetries: 3 });
});
it("still simulates a first send that only declares rebroadcast: true", async () => {
  const f = await fixture(), signature = bs58.encode(f.transaction.signatures[0]!); mocks.send.mockResolvedValue(signature);
  mocks.statuses.mockResolvedValueOnce({ value: [null] }).mockResolvedValue({ value: [{ confirmationStatus: "confirmed" }] });
  expect(await (await POST(f.request({ rebroadcast: true }))).json()).toEqual({ signature,
    rebroadcastPermit: issueCleanupRebroadcastPermit("batch-test-secret", f.body.wallet, signature, 100) });
  expect(mocks.simulate).toHaveBeenCalledOnce();
  expect(mocks.send).toHaveBeenCalledWith(expect.any(Uint8Array), { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
});
it("still simulates a rebroadcast whose permit does not match this signature", async () => {
  const f = await fixture(), signature = bs58.encode(f.transaction.signatures[0]!); mocks.send.mockResolvedValue(signature);
  mocks.statuses.mockResolvedValueOnce({ value: [null] }).mockResolvedValue({ value: [{ confirmationStatus: "confirmed" }] });
  const other = issueCleanupRebroadcastPermit("batch-test-secret", f.body.wallet, "6".repeat(64), 100);
  expect(await (await POST(f.request({ rebroadcast: true, rebroadcastPermit: other }))).json()).toMatchObject({ signature });
  expect(mocks.simulate).toHaveBeenCalledOnce();
});
it("still sends a signed cleanup after the quote TTL if lastValidBlockHeight has not passed", async () => {
  const f = await fixture(); f.body.summary.expiresAt = Date.now() - 1;
  const permit = issueCleanupBatchPermit("batch-test-secret", { ...f.input, summary: f.body.summary });
  const signature = bs58.encode(f.transaction.signatures[0]!); mocks.send.mockResolvedValue(signature);
  expect(await (await POST(f.request({ summary: f.body.summary, permit }))).json()).toMatchObject({ signature });
  expect(mocks.send).toHaveBeenCalled();
});
it.each(["Fetch is aborted", "429 Too Many Requests", "RPC timeout"])("preserves uncertain send result %s for on-chain verification", async error => {
  const f = await fixture(); mocks.send.mockRejectedValue(new Error(error));
  const result = await (await POST(f.request())).json(); expect(result.sent).toBeUndefined(); expect(mocks.send).toHaveBeenCalledOnce();
});
it("does not claim not-sent when the RPC returns a different signature", async () => {
  const f = await fixture(); mocks.send.mockResolvedValue(bs58.encode(new Uint8Array(64).fill(8)));
  const result = await (await POST(f.request())).json();
  expect(result.sent).toBeUndefined(); expect(mocks.send).toHaveBeenCalledOnce();
});


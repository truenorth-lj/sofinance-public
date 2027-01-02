import { beforeEach, expect, it, vi } from "vitest";
import { Keypair, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createCloseAccountInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { CompoundRecoverySummary } from "@sofinance/engine/compound-recovery-types";
vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/config/server-env", () => ({
  getSigningSecret: () => "batch-test-secret",
  getSigningSecrets: () => ["batch-test-secret"],
}));
import { issueCleanupBatchPermit, verifyCleanupBatchPermit } from "./compound-cleanup-batch";
import { refreshCleanupBatchBlockhash } from "./cleanup-fresh-blockhash";

async function preparedItem() {
  const signer = Keypair.generate(), wallet = signer.publicKey.toBase58(), seed = "refresh_batch", mint = Keypair.generate().publicKey;
  const source = await PublicKey.createWithSeed(signer.publicKey, seed, TOKEN_PROGRAM_ID);
  const blockhash = Keypair.generate().publicKey.toBase58();
  const transaction = new VersionedTransaction(new TransactionMessage({ payerKey: signer.publicKey, recentBlockhash: blockhash,
    instructions: [createCloseAccountInstruction(source, signer.publicKey, signer.publicKey)] }).compileToV0Message());
  const summary: CompoundRecoverySummary = { operation: "recovery", simulated: true, wallet, compoundAccounts: [{ seed, address: source.toBase58(),
    mint: mint.toBase58(), program: TOKEN_PROGRAM_ID.toBase58(), space: 165, rentLamports: 2039280, sourceLamports: 2039280,
    amount: "0", decimals: 6, destination: getAssociatedTokenAddressSync(mint, signer.publicKey).toBase58() }],
    blockhash, lastValidBlockHeight: 100, expiresAt: Date.now() + 10_000, sizeBytes: transaction.serialize().length, feeLamports: 5000 };
  const permit = issueCleanupBatchPermit("batch-test-secret", { wallet, summary, message: Buffer.from(transaction.message.serialize()).toString("base64") });
  return { wallet, item: { summary, permit, unsignedTransaction: Buffer.from(transaction.serialize()).toString("base64") }, transaction };
}

beforeEach(() => vi.unstubAllEnvs());

it("restamps every prepared cleanup with a later blockhash and a matching permit", async () => {
  const { wallet, item, transaction } = await preparedItem();
  const fresh = Keypair.generate().publicKey.toBase58();
  const connection = { getLatestBlockhash: vi.fn(async () => ({ blockhash: fresh, lastValidBlockHeight: 250 })) };
  const next = await refreshCleanupBatchBlockhash(connection as never, wallet, [item], ["closed"]);
  const restamped = VersionedTransaction.deserialize(Buffer.from(next.transactions[0]!.unsignedTransaction, "base64"));
  expect(next.alreadyClosed).toEqual(["closed"]);
  expect(next.blockhashFetchedAt).toBeGreaterThan(0);
  expect(restamped.message.recentBlockhash).toBe(fresh);
  expect(next.transactions[0]!.summary.blockhash).toBe(fresh);
  expect(next.transactions[0]!.summary.lastValidBlockHeight).toBe(250);
  expect(next.transactions[0]!.summary.expiresAt).toBeGreaterThan(item.summary.expiresAt);
  expect(TransactionMessage.decompile(restamped.message).instructions.map(ix => Buffer.from(ix.data).toString("hex")))
    .toEqual(TransactionMessage.decompile(transaction.message).instructions.map(ix => Buffer.from(ix.data).toString("hex")));
  expect(verifyCleanupBatchPermit("batch-test-secret", { wallet, summary: next.transactions[0]!.summary,
    message: Buffer.from(restamped.message.serialize()).toString("base64") }, next.transactions[0]!.permit)).toBe(true);
});

it("refuses a refresh whose permit does not match the prepared message", async () => {
  const { wallet, item } = await preparedItem();
  const connection = { getLatestBlockhash: vi.fn(async () => ({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 250 })) };
  await expect(refreshCleanupBatchBlockhash(connection as never, wallet, [{ ...item, permit: "00".repeat(32) }])).rejects.toThrow("authorization");
});

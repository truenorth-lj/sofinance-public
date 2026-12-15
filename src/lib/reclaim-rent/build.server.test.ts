import { Keypair, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { issueReclaimPermit, validReclaimSignature, verifyReclaimPermit } from "./build.server";
import type { ReclaimItem } from "./model";
import type { ReclaimSummary } from "./types";

vi.mock("server-only", () => ({}));

const wallet = Keypair.generate();
const summary = (items: ReclaimItem[] = []): ReclaimSummary => ({ operation: "reclaim", wallet: wallet.publicKey.toBase58(), items, feeLamports: 5000, sizeBytes: 700,
  blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 100, expiresAt: 1_800_000_000_000 });
const message = Buffer.from("serialized-message").toString("base64");

describe("reclaim permit", () => {
  const input = () => ({ wallet: wallet.publicKey.toBase58(), summary: summary(), message });

  it("verifies for the wallet, summary and message it was issued for", () => {
    const base = input();
    expect(verifyReclaimPermit("secret", base, issueReclaimPermit("secret", base))).toBe(true);
  });

  it("rejects another secret, wallet, message or summary", () => {
    const base = input(), permit = issueReclaimPermit("secret", base);
    expect(verifyReclaimPermit("other-secret", base, permit)).toBe(false);
    expect(verifyReclaimPermit("secret", { ...base, wallet: Keypair.generate().publicKey.toBase58() }, permit)).toBe(false);
    expect(verifyReclaimPermit("secret", { ...base, message: Buffer.from("another").toString("base64") }, permit)).toBe(false);
    expect(verifyReclaimPermit("secret", { ...base, summary: { ...base.summary, feeLamports: 9000 } }, permit)).toBe(false);
    expect(verifyReclaimPermit("secret", base, "not-a-permit")).toBe(false);
  });
});

describe("validReclaimSignature", () => {
  const transaction = () => new VersionedTransaction(new TransactionMessage({ payerKey: wallet.publicKey, recentBlockhash: Keypair.generate().publicKey.toBase58(),
    instructions: [SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: wallet.publicKey, lamports: 1 })] }).compileToV0Message());

  it("accepts a transaction the wallet signed, and nothing unsigned or signed by someone else", () => {
    const signed = transaction(); signed.sign([wallet]);
    expect(validReclaimSignature(signed, wallet.publicKey.toBase58())).toBe(true);
    expect(validReclaimSignature(transaction(), wallet.publicKey.toBase58())).toBe(false);
    expect(validReclaimSignature(signed, Keypair.generate().publicKey.toBase58())).toBe(false);
  });
});

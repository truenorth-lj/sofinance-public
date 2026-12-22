import { ComputeBudgetProgram, Keypair, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { afterEach, describe, expect, it } from "vitest";
import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import { createJupiterRelayStore } from "@/lib/jupiter/browser-relay";
import { TxNotSentError, txFailureKind } from "@/lib/tx-pipeline";
import { dexTxAdapter } from "./tx-adapter";
import type { DexDescriptor } from "./types";

const wallet = Keypair.fromSeed(new Uint8Array(32).fill(7));
const blockhash = Keypair.fromSeed(new Uint8Array(32).fill(8)).publicKey.toBase58();
const descriptor = (positionCosigner: DexDescriptor["meta"]["positionCosigner"]) => ({ id: "some-dex", meta: { positionCosigner } }) as unknown as DexDescriptor;
const request = { poolId: "Pool1111111111111111111111111111111111111111", range: { kind: "preset" as const, presetId: "standard" }, input: { token: "Mint111111111111111111111111111111111111111", amountRaw: "100" }, slippageBps: 50 };
const tx = (payer: PublicKey, extraSigner?: PublicKey) => Buffer.from(new VersionedTransaction(new TransactionMessage({
  payerKey: payer, recentBlockhash: blockhash,
  instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 1000 }),
    ...(extraSigner ? [new TransactionInstruction({ programId: ComputeBudgetProgram.programId, keys: [{ pubkey: extraSigner, isSigner: true, isWritable: true }], data: Buffer.alloc(0) })] : [])],
}).compileToV0Message()).serialize()).toString("base64");

let restore: (() => void) | undefined;
afterEach(() => restore?.());
function serve(respond: (url: string, body: Record<string, unknown>) => { status?: number; body: unknown }) {
  const seen: { url: string; body: Record<string, unknown> }[] = [];
  restore = setFetchReplay(async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}"));
    seen.push({ url, body });
    const out = respond(url, body);
    return Response.json(out.body, { status: out.status ?? 200 });
  });
  return seen;
}
const input = (cosigner: DexDescriptor["meta"]["positionCosigner"], step = 1) =>
  ({ descriptor: descriptor(cosigner), context: { step, priorSignatures: [] }, relayStore: createJupiterRelayStore(), request });

describe("dexTxAdapter", () => {
  it("creates the browser cosigner on step 1, sends only its public key, and signs BEFORE the wallet, which sends", async () => {
    const seen = serve((_url, body) => {
      const cosigner = new PublicKey((body.request as { cosigner: string }).cosigner);
      return { body: { step: 1, of: 2, label: "Set up", done: false, planToken: "p", prepared: { kind: "solana-tx", transaction: tx(wallet.publicKey, cosigner), lastValidBlockHeight: 9, cosignRef: cosigner.toBase58(), sendPermit: "s", landedPermit: "l" } } };
    });
    const prepared = await dexTxAdapter("open").prepare(input("ephemeral-keypair"), { wallet: wallet.publicKey.toBase58() });
    expect(seen[0]!.url).toBe("/api/dex/some-dex/open");
    expect(seen[0]!.body).toMatchObject({ step: 1, priorSignatures: [], request: { owner: wallet.publicKey.toBase58() } });
    expect(JSON.stringify(seen[0]!.body)).not.toMatch(/secret/i);
    expect(prepared).toMatchObject({ lastValidBlockHeight: 9, sendPermit: "s", landedPermit: "l", result: { planToken: "p" } });
    expect(prepared.cosign).toBeTypeOf("function"); // sign-only wallets: the position key signs after the wallet, then relay
    const presigned = prepared.presign!(VersionedTransaction.deserialize(prepared.transaction.serialize()));
    expect(presigned.signatures[0]!.every((byte) => byte === 0)).toBe(true); // the wallet's slot is left to the wallet
    expect(presigned.signatures[1]!.some((byte) => byte !== 0)).toBe(true);
    presigned.sign([wallet]);
    expect(presigned.signatures.every((signature) => signature.some((byte) => byte !== 0))).toBe(true);
    prepared.dispose?.();
  });

  it("sends no cosigner when the DEX needs none, and refuses an unexpected extra signer", async () => {
    const stranger = Keypair.generate().publicKey;
    const seen = serve(() => ({ body: { step: 1, of: 1, label: "x", done: true, prepared: { kind: "solana-tx", transaction: tx(wallet.publicKey, stranger), lastValidBlockHeight: 9 } } }));
    await expect(dexTxAdapter("open").prepare(input("none"), { wallet: wallet.publicKey.toBase58() })).rejects.toBeInstanceOf(TxNotSentError);
    expect((seen[0]!.body.request as Record<string, unknown>).cosigner).toBeUndefined();
  });

  it("refuses a step paid by another wallet", async () => {
    serve(() => ({ body: { step: 1, of: 1, label: "x", done: true, prepared: { kind: "solana-tx", transaction: tx(Keypair.generate().publicKey), lastValidBlockHeight: 9 } } }));
    await expect(dexTxAdapter("open").prepare(input("none"), { wallet: wallet.publicKey.toBase58() })).rejects.toThrow(/does not match your wallet/);
  });

  it("surfaces the route's plain-English error and code", async () => {
    serve(() => ({ status: 422, body: { error: "This range is not available to open yet.", code: "RANGE_UNSUPPORTED" } }));
    await expect(dexTxAdapter("open").prepare(input("none"), { wallet: wallet.publicKey.toBase58() })).rejects.toMatchObject({ message: "This range is not available to open yet.", code: "RANGE_UNSUPPORTED" });
  });

  it("treats a 502 HTML prepare page as not sent, with the HTTP status, not a JSON SyntaxError", async () => {
    restore = setFetchReplay(async () => new Response("<!DOCTYPE html><html><body>Bad gateway</body></html>", {
      status: 502, headers: { "Content-Type": "text/html" },
    }));
    const error = await dexTxAdapter("compound").prepare(
      { descriptor: descriptor("none"), context: { step: 1, priorSignatures: [] }, relayStore: createJupiterRelayStore(), positionKey: "meteora-dlmm:abc" as never },
      { wallet: wallet.publicKey.toBase58() },
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TxNotSentError);
    expect(error).not.toBeInstanceOf(SyntaxError);
    expect(txFailureKind(error)).toBe("not-sent");
    expect((error as Error).message).toMatch(/HTTP 502/);
    expect((error as Error).message).toMatch(/temporarily unavailable/);
    expect((error as Error).message).toMatch(/safe to retry/);
    expect((error as Error).message).not.toMatch(/Unexpected token/);
  });

  it("treats an empty non-JSON prepare response as not sent, with the HTTP status", async () => {
    restore = setFetchReplay(async () => new Response("", { status: 503 }));
    const error = await dexTxAdapter("compound").prepare(
      { descriptor: descriptor("none"), context: { step: 1, priorSignatures: [] }, relayStore: createJupiterRelayStore(), positionKey: "orca-whirlpool:abc" as never },
      { wallet: wallet.publicKey.toBase58() },
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TxNotSentError);
    expect(txFailureKind(error)).toBe("not-sent");
    expect((error as Error).message).toMatch(/HTTP 503/);
  });

  it("treats a malformed answer as not sent: a non-object error body, a wrong step, an EVM or incomplete Solana step", async () => {
    const prepare = () => dexTxAdapter("open").prepare(input("none"), { wallet: wallet.publicKey.toBase58() });
    serve(() => ({ status: 500, body: null }));
    await expect(prepare()).rejects.toMatchObject({ message: "Preparation failed. Nothing was sent.", code: undefined });
    serve(() => ({ status: 502, body: { error: 42, code: ["x"] } }));
    await expect(prepare()).rejects.toMatchObject({ message: "Preparation failed. Nothing was sent.", code: undefined });
    for (const body of [
      null,
      { step: 2, prepared: { kind: "solana-tx", transaction: tx(wallet.publicKey), lastValidBlockHeight: 9 } },
      { step: 1, prepared: { kind: "evm-tx", chainId: 1, to: "0x", data: "0x", value: "0" } },
      { step: 1, prepared: { kind: "solana-tx", transaction: tx(wallet.publicKey) } },
    ]) {
      serve(() => ({ body }));
      await expect(prepare(), JSON.stringify(body)).rejects.toThrow(/does not match your request/);
    }
  });

  it("prepares a recovery step from the position key", async () => {
    const seen = serve(() => ({ body: { step: 1, of: 1, label: "Close", done: true, prepared: { kind: "solana-tx", transaction: tx(wallet.publicKey), lastValidBlockHeight: 9 } } }));
    const adapter = dexTxAdapter("recovery");
    expect(adapter.flow).toBe("withdraw");
    const prepared = await adapter.prepare({ descriptor: descriptor("ephemeral-keypair"), context: { step: 1, priorSignatures: [] }, relayStore: createJupiterRelayStore(), positionKey: "some-dex:abc" as never }, { wallet: wallet.publicKey.toBase58() });
    expect(seen[0]!.url).toBe("/api/dex/some-dex/recovery");
    expect(seen[0]!.body).toMatchObject({ wallet: wallet.publicKey.toBase58(), positionKey: "some-dex:abc" });
    expect(prepared.cosign).toBeUndefined();
    expect(prepared.presign).toBeUndefined();
  });

  it("prepares add / withdraw / claim / compound with the owner and only that op's fields (the route's strict bodies), with their own flow and toast", async () => {
    const seen = serve(() => ({ body: { step: 1, of: 1, label: "x", done: true, prepared: { kind: "solana-tx", transaction: tx(wallet.publicKey), lastValidBlockHeight: 9 } } }));
    const owner = wallet.publicKey.toBase58();
    const base = { descriptor: descriptor("ephemeral-keypair"), context: { step: 1, priorSignatures: [] }, relayStore: createJupiterRelayStore(), positionKey: "some-dex:abc" as never };
    const add = dexTxAdapter("add");
    const withdraw = dexTxAdapter("withdraw");
    const claim = dexTxAdapter("claim");
    const compound = dexTxAdapter("compound");
    const added = await add.prepare({ ...base, input: { token: "Mint111111111111111111111111111111111111111", amountRaw: "100" } }, { wallet: owner });
    const withdrawn = await withdraw.prepare({ ...base, fraction: 0.25, output: "pool-tokens" }, { wallet: owner });
    const claimed = await claim.prepare(base, { wallet: owner });
    const compounded = await compound.prepare(base, { wallet: owner });
    // No extra signer: the pipeline's default applies (a signAndSend wallet sends; a sign-only wallet relays).
    expect([added, withdrawn, claimed, compounded].map((p) => [p.cosign, p.presign])).toEqual([[undefined, undefined], [undefined, undefined], [undefined, undefined], [undefined, undefined]]);
    expect(seen.map((item) => item.url)).toEqual(["/api/dex/some-dex/add", "/api/dex/some-dex/withdraw", "/api/dex/some-dex/claim", "/api/dex/some-dex/compound"]);
    const step = { step: 1, priorSignatures: [] };
    expect(seen[0]!.body).toEqual({ owner, positionKey: "some-dex:abc", input: { token: "Mint111111111111111111111111111111111111111", amountRaw: "100" }, ...step });
    expect(seen[1]!.body).toEqual({ owner, positionKey: "some-dex:abc", fraction: 0.25, output: "pool-tokens", ...step });
    expect(seen[2]!.body).toEqual({ owner, positionKey: "some-dex:abc", ...step });
    expect(seen[3]!.body).toEqual({ owner, positionKey: "some-dex:abc", ...step });
    expect(claimed.cosign).toBeUndefined(); // only step 1 of an open makes a cosigner
    expect([add.flow, withdraw.flow, claim.flow, compound.flow]).toEqual(["add", "withdraw", "claim", "compound"]);
    expect([add.successTitle, withdraw.successTitle, claim.successTitle, compound.successTitle]).toEqual(["Liquidity added", "Withdrawal confirmed", "Fees claimed", "Fees compounded"]);
  });
});

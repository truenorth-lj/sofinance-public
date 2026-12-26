// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Compound all must never read the fee payer's balance from the browser: the spy wraps the real module and the gate tests assert it stays unused.
const browserRpc = vi.hoisted(() => ({ rpcConnection: vi.fn() }));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sofinance/engine/rpc")>();
  browserRpc.rpcConnection.mockImplementation(actual.rpcConnection);
  return { ...actual, rpcConnection: browserRpc.rpcConnection };
});
import bs58 from "bs58";
import { TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { dexDescriptors } from "@/lib/dex/client";
import { raydiumCompoundPrepared } from "@/lib/test-support/raydium-compound-prepared";
import { compoundHistoryFixture } from "@sofinance/engine/test-support/compound-history-fixture";
import { BLOCKHASH, testKeypair } from "@/lib/test-support/send-fixtures";
import { resetCancelChecks, TX_PREFLIGHT_POLICY, type TxWallet } from "@/lib/tx-pipeline";
import { compoundAttemptKey, loadCompoundAttempt } from "@sofinance/engine/compound-attempt";
import type { CompoundAllDeps, RowContext } from "@/lib/compound-all/runner";
import { compoundRaydiumPosition, compoundRegistryPosition, createCompoundAllExecutors, ROW_EARLIER_COMPOUND, ROW_LOCKED, ROW_RECORDS_INVALID,
  ROW_MAY_BE_ON_CHAIN, ROW_STILL_CONFIRMING } from "./compound-all-executors";
import { beginPositionOp, resetPositionOpLocks } from "../../unified-positions/position-op-lock";
import { INSUFFICIENT_SOL_FOR_BATCH, SOL_BALANCE_UNKNOWN, solBudgetDebitLamports, solBudgetFromCompoundSummary, solBudgetFromNetworkFee, solBudgetNeededLamports } from "@/lib/compound-all/sol-budget";
import { COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX } from "@/lib/compound-all/skip-threshold";
import type { CompoundAllRow } from "@/lib/compound-all/state";
import type { TxChainStatus } from "@/lib/tx-pipeline";

const positionMint = testKeypair(80).publicKey.toBase58();
let walletAddress: string;
let prepares: number;
let preparedSeries: ReturnType<typeof raydiumCompoundPrepared>[];
let confirmReply: (signature: string) => unknown;
let requests: string[];
let stages: string[];
const context = (current = () => true): RowContext => ({ isCurrent: current, onStage: (stage) => { stages.push(stage); } });
const signingWallet = (): TxWallet & { sign: ReturnType<typeof vi.fn> } => {
  const sign = vi.fn(async (tx: VersionedTransaction) => { tx.sign([testKeypair(1)]); return tx; });
  return { address: walletAddress, signTransaction: sign, sign };
};
const noWait = { intervalMs: 1, maxWaitMs: 50, sleep: async () => {} };
async function settle(outcome: Awaited<ReturnType<CompoundAllDeps["runRow"]>>) {
  return outcome.status === "confirm-pending" || outcome.status === "check-pending" ? outcome.release : outcome;
}


beforeEach(() => {
  window.localStorage.clear();
  walletAddress = compoundHistoryFixture().wallet;
  prepares = 0; requests = []; stages = [];
  preparedSeries = [];
  confirmReply = (signature) => ({ signature, status: "success", chainStatus: "success", state: null });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    requests.push(url);
    const body = JSON.parse(String(init?.body || "{}"));
    if (url === "/api/compound-prepare") {
      prepares++;
      const prepared = raydiumCompoundPrepared(typeof body.positionMint === "string" ? body.positionMint : positionMint);
      // Every prepare is fresh: a new blockhash, so a retry can never resend the old transaction.
      const tx = VersionedTransaction.deserialize(Buffer.from(prepared.unsignedTransaction, "base64"));
      const blockhash = bs58.encode(new Uint8Array(32).fill(7 + prepares));
      const fresh = new VersionedTransaction(new TransactionMessage({ payerKey: testKeypair(1).publicKey, recentBlockhash: blockhash,
        instructions: TransactionMessage.decompile(tx.message).instructions }).compileToV0Message());
      const next = { ...prepared, summary: { ...prepared.summary, blockhash, walletLamports: "1000000000" }, unsignedTransaction: Buffer.from(fresh.serialize()).toString("base64") };
      preparedSeries.push(next);
      return Response.json(next);
    }
    if (url === "/api/tx-send") {
      const signed = VersionedTransaction.deserialize(Buffer.from(body.signedTransaction, "base64"));
      return Response.json({ signature: bs58.encode(signed.signatures[0]!) });
    }
    if (url === "/api/tx-landed") return Response.json({ status: "not-landed" });
    if (url === "/api/compound-confirm") return Response.json(confirmReply(body.attempt.signature));
    return Response.json({ error: `unexpected ${url}` }, { status: 500 });
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); resetCancelChecks(); resetPositionOpLocks(); });

describe("Raydium row (extracted per-position compound)", () => {
  it("hands the wallet exactly the prepared bytes, saves the attempt and confirms", async () => {
    const wallet = signingWallet();
    const outcome = await compoundRaydiumPosition({ wallet, positionMint, storage: window.localStorage, context: context(), confirm: noWait });
    expect(outcome.status).toBe("done");
    const asked = wallet.sign.mock.calls[0]![0] as VersionedTransaction;
    expect(Buffer.from(asked.message.serialize()))
      .toEqual(Buffer.from(VersionedTransaction.deserialize(Buffer.from(preparedSeries[0]!.unsignedTransaction, "base64")).message.serialize()));
    const saved = loadCompoundAttempt(window.localStorage, walletAddress, positionMint).attempt!;
    expect(outcome).toEqual({ status: "done", signature: saved.signature });
    expect(saved).toMatchObject({ kind: "compound", positionMint });
    expect(requests).toEqual(["/api/compound-prepare", "/api/tx-send", "/api/compound-confirm"]);
    expect(stages).toEqual(["preparing", "awaiting-wallet", "confirming", "confirming"]);
  });

  it("asks for no earlier harvest accounts (the final cleanup row handles them)", async () => {
    const fetchMock = vi.mocked(fetch);
    await compoundRaydiumPosition({ wallet: signingWallet(), positionMint, storage: window.localStorage, context: context(), confirm: noWait });
    const call = fetchMock.mock.calls.find(([url]) => url === "/api/compound-prepare")!;
    expect(JSON.parse(String(call[1]!.body))).toEqual({ wallet: walletAddress, positionMint, sourceSignatures: [] });
  });

  it("voids an unsigned prompt at the preflight deadline (55 s after prepare), and Retry prepares a fresh transaction", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    expect(TX_PREFLIGHT_POLICY).toMatchObject({ maxPromptMs: 60_000, blockhashSafeMs: 55_000 });
    const hanging = { address: walletAddress, signTransaction: vi.fn(() => new Promise<VersionedTransaction>(() => {})) };
    const waitVoided = vi.fn(async () => ({ status: "expired" as const }));
    const first = compoundRaydiumPosition({ wallet: hanging, positionMint, storage: window.localStorage, context: context(), waitVoided, confirm: noWait });
    await vi.advanceTimersByTimeAsync(54_000);
    expect(waitVoided).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    const outcome = await first;
    expect(outcome).toMatchObject({ status: "expired", retryable: true });
    expect(waitVoided).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(compoundAttemptKey(walletAddress, positionMint))).toBeNull();
    vi.useRealTimers();
    // Retry: a new prepare with a new blockhash, and that is what the wallet signs.
    const wallet = signingWallet();
    const second = await compoundRaydiumPosition({ wallet, positionMint, storage: window.localStorage, context: context(), confirm: noWait });
    expect(second.status).toBe("done");
    expect(prepares).toBe(2);
    const asked = wallet.sign.mock.calls[0]![0] as VersionedTransaction;
    expect(asked.message.recentBlockhash).toBe(preparedSeries[1]!.summary.blockhash);
    expect(asked.message.recentBlockhash).not.toBe(preparedSeries[0]!.summary.blockhash);
  });

  it("a voided prompt whose transaction landed anyway: the row confirms that signature, with no second prepare", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const landed = bs58.encode(new Uint8Array(64).fill(9));
    const hanging = { address: walletAddress, signTransaction: vi.fn(() => new Promise<VersionedTransaction>(() => {})) };
    const waitVoided = vi.fn(async () => ({ status: "landed" as const, signature: landed }));
    const run = compoundRaydiumPosition({ wallet: hanging, positionMint, storage: window.localStorage, context: context(), waitVoided, confirm: noWait });
    await vi.advanceTimersByTimeAsync(TX_PREFLIGHT_POLICY.blockhashSafeMs + 1);
    const outcome = await run;
    expect(waitVoided).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ status: "done", signature: landed });
    expect(loadCompoundAttempt(window.localStorage, walletAddress, positionMint).attempt).toMatchObject({ kind: "compound", positionMint, signature: landed });
    expect(prepares).toBe(1);
    expect(requests.filter((url) => url === "/api/compound-confirm").length).toBeGreaterThan(0);
  });

  it("a voided prompt that can't be checked (unknown): failed, not retryable, nothing saved, no second prepare", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const hanging = { address: walletAddress, signTransaction: vi.fn(() => new Promise<VersionedTransaction>(() => {})) };
    const waitVoided = vi.fn(async () => ({ status: "unknown" as const }));
    const run = compoundRaydiumPosition({ wallet: hanging, positionMint, storage: window.localStorage, context: context(), waitVoided, confirm: noWait });
    await vi.advanceTimersByTimeAsync(TX_PREFLIGHT_POLICY.blockhashSafeMs + 1);
    const outcome = await run;
    expect(outcome).toMatchObject({ status: "failed", retryable: false });
    expect(outcome).not.toHaveProperty("notSigned");
    expect(window.localStorage.getItem(compoundAttemptKey(walletAddress, positionMint))).toBeNull();
    expect(prepares).toBe(1);
  });

  it("maps a wallet rejection to a retryable rejected row with nothing saved", async () => {
    const wallet = { address: walletAddress, signTransaction: vi.fn(async () => { throw Object.assign(new Error("User rejected the request."), { code: 4001 }); }) };
    const outcome = await compoundRaydiumPosition({ wallet, positionMint, storage: window.localStorage, context: context(), confirm: noWait,
      waitVoided: async () => ({ status: "expired" }) });
    expect(outcome).toMatchObject({ status: "rejected", retryable: true });
    expect(window.localStorage.getItem(compoundAttemptKey(walletAddress, positionMint))).toBeNull();
  });

  it("a chain failure is a retryable failed row; a compound still pending is not retryable", async () => {
    confirmReply = (signature) => ({ signature, status: "failed", chainStatus: "failed", state: null });
    expect(await compoundRaydiumPosition({ wallet: signingWallet(), positionMint, storage: window.localStorage, context: context(), confirm: noWait }))
      .toMatchObject({ status: "failed", retryable: true });
    confirmReply = (signature) => ({ signature, status: "pending", chainStatus: "pending", state: null });
    expect(await compoundRaydiumPosition({ wallet: signingWallet(), positionMint, storage: window.localStorage, context: context(), confirm: noWait }))
      .toEqual({ status: "failed", error: ROW_STILL_CONFIRMING, retryable: false, outcomeUnconfirmed: true });
    confirmReply = (signature) => ({ signature, status: "manual-review", chainStatus: "unknown", state: null });
    expect(await compoundRaydiumPosition({ wallet: signingWallet(), positionMint, storage: window.localStorage, context: context(), confirm: noWait }))
      .toEqual({ status: "failed", error: ROW_MAY_BE_ON_CHAIN, retryable: false, outcomeUnconfirmed: true });
  });

  it("a cancel after prepare stops before the wallet is asked", async () => {
    const wallet = signingWallet();
    const outcome = await compoundRaydiumPosition({ wallet, positionMint, storage: window.localStorage, context: context(() => false), confirm: noWait });
    expect(outcome).toMatchObject({ status: "failed", notSigned: true });
    expect(wallet.sign).not.toHaveBeenCalled();
  });
});

describe("registry row (Meteora: runTx + dexTxAdapter('compound'))", () => {
  const descriptor = dexDescriptors.descriptorFor("meteora-dlmm")!;
  const key = "meteora-dlmm:met1" as const;
  function stepResponse() {
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: testKeypair(1).publicKey, recentBlockhash: BLOCKHASH, instructions: [] }).compileToV0Message());
    return { step: 1, of: 1, done: true, label: "Claim the position's fees and add them back into it.",
      prepared: { kind: "solana-tx", transaction: Buffer.from(tx.serialize()).toString("base64"), lastValidBlockHeight: 150, positionMint: "met1",
        sendPermit: "s", landedPermit: "l" } };
  }
  beforeEach(() => {
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (url === "/api/dex/meteora-dlmm/compound") { requests.push(String(url)); return Response.json(stepResponse()); }
      return base(url, init);
    });
  });
  it("prepares through the shared DEX route, sends, and waits for Solana", async () => {
    const wallet = signingWallet();
    const poll = vi.fn(async () => "confirmed" as const);
    const outcome = await compoundRegistryPosition({ wallet, descriptor, positionKey: key, storage: window.localStorage, context: context(),
      simulate: async () => ({ ok: true }), poll });
    expect(outcome.status).toBe("done");
    expect(requests).toEqual(["/api/dex/meteora-dlmm/compound", "/api/tx-send"]);
    expect(poll).toHaveBeenCalledWith(expect.objectContaining({ lastValidBlockHeight: 150 }));
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/dex/meteora-dlmm/compound")![1]!.body));
    expect(body).toMatchObject({ owner: walletAddress, positionKey: key, step: 1, priorSignatures: [] });
  });
  it.each([["expired", "expired"], ["failed", "failed"]] as const)("a %s chain result is a retryable %s row", async (chain, status) => {
    const outcome = await compoundRegistryPosition({ wallet: signingWallet(), descriptor, positionKey: key, storage: window.localStorage, context: context(),
      simulate: async () => ({ ok: true }), poll: async () => chain });
    expect(outcome).toMatchObject({ status, retryable: true });
  });
  it("a throw after runTx resolved (signature tracking) is failed and not retryable: no Retry can resend", async () => {
    const poll = vi.fn(async () => "confirmed" as const);
    const outcome = await compoundRegistryPosition({ wallet: signingWallet(), descriptor, positionKey: "meteora-dlmm:met3", storage: window.localStorage,
      context: context(), simulate: async () => ({ ok: true }), poll, track: () => { throw new Error("lock state lost"); } });
    expect(outcome).toEqual({ status: "failed", error: "lock state lost", retryable: false });
    expect(requests).toContain("/api/tx-send");
    expect(poll).not.toHaveBeenCalled();
  });
  it("a poll that throws after the send is failed and not retryable", async () => {
    const outcome = await compoundRegistryPosition({ wallet: signingWallet(), descriptor, positionKey: "meteora-dlmm:met4", storage: window.localStorage,
      context: context(), simulate: async () => ({ ok: true }), poll: async () => { throw new Error("rpc down"); } });
    expect(outcome).toEqual({ status: "failed", error: "rpc down", retryable: false });
  });
  it("a rejection is a retryable rejected row", async () => {
    const wallet = { address: walletAddress, signTransaction: vi.fn(async () => { throw Object.assign(new Error("User rejected the request."), { code: 4001 }); }) };
    const outcome = await compoundRegistryPosition({ wallet, descriptor, positionKey: "meteora-dlmm:met2", storage: window.localStorage, context: context(),
      simulate: async () => ({ ok: true }), poll: async () => "confirmed" });
    expect(outcome).toMatchObject({ status: "rejected", retryable: true });
  });
});

describe("executors", () => {
  it("refuses a row whose position already has an op in flight", async () => {
    const release = beginPositionOp("meteora-dlmm:busy")!;
    const deps = createCompoundAllExecutors({ wallet: signingWallet(), storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }) });
    const row = { key: "meteora-dlmm:busy" as const, dex: "meteora-dlmm" as const, flow: "registry" as const, positionId: "busy", partToWallet: false, selected: true, status: "preparing" as const, attempts: 1 };
    expect(await deps.runRow(row, context())).toEqual({ status: "failed", error: ROW_LOCKED, retryable: true, notSigned: true });
    release();
  });
  it("refuses a row whose flow is not what the registry says for its DEX", async () => {
    const deps = createCompoundAllExecutors({ wallet: signingWallet(), storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }) });
    const base = { selected: true, status: "preparing" as const, attempts: 1, partToWallet: false };
    for (const row of [{ ...base, key: "meteora-dlmm:m" as const, dex: "meteora-dlmm" as const, flow: "native-harvest" as const, positionId: "m" },
      { ...base, key: "orca-whirlpool:o" as const, dex: "orca-whirlpool" as const, flow: "native-harvest" as const, positionId: "o" },
      { ...base, key: "uniswap-v4-rhc:u" as const, dex: "uniswap-v4-rhc" as const, flow: "registry" as const, positionId: "u" }]) {
      expect(await deps.runRow(row, context())).toMatchObject({ status: "failed", retryable: false, notSigned: true });
    }
    expect(requests).toEqual([]);
  });
  it("a Raydium row waits for an earlier saved compound to settle (the row button's canStart): nothing is prepared", async () => {
    const fixture = compoundHistoryFixture();
    const { persistCompoundAttempt } = await import("@sofinance/engine/compound-attempt");
    persistCompoundAttempt(window.localStorage, { ...fixture.attempt, positionMint, summary: { ...fixture.attempt.summary, positionMint } });
    confirmReply = (signature) => ({ signature, status: "pending", chainStatus: "pending", state: null });
    const deps = createCompoundAllExecutors({ wallet: signingWallet(), storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }), confirm: noWait });
    const row = { key: `raydium-clmm:${positionMint}` as const, dex: "raydium-clmm" as const, flow: "native-harvest" as const, positionId: positionMint,
      partToWallet: false, selected: true, status: "preparing" as const, attempts: 1 };
    expect(await deps.runRow(row, context())).toEqual({ status: "failed", error: ROW_EARLIER_COMPOUND, retryable: true, notSigned: true });
    expect(prepares).toBe(0);
    // Once Solana settles it, Retry goes ahead.
    confirmReply = (signature) => ({ signature, status: "success", chainStatus: "success", state: null });
    expect((await settle(await deps.runRow(row, context()))).status).toBe("done");
    expect(prepares).toBe(1);
  });
  it("unreadable saved compound records refuse the Raydium row and the cleanup, without a Retry", async () => {
    const { compoundReceiptsKey } = await import("@sofinance/engine/compound-attempt");
    window.localStorage.setItem(compoundAttemptKey(walletAddress, positionMint), "{not json");
    window.localStorage.setItem(compoundReceiptsKey(walletAddress), "{not json");
    const cleanupBatch = vi.fn(async () => ({ status: "done" as const }));
    const deps = createCompoundAllExecutors({ wallet: signingWallet(), storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex), cleanupBatch });
    const row = { key: `raydium-clmm:${positionMint}` as const, dex: "raydium-clmm" as const, flow: "native-harvest" as const, positionId: positionMint,
      partToWallet: false, selected: true, status: "preparing" as const, attempts: 1 };
    expect(await deps.runRow(row, context())).toEqual({ status: "failed", error: ROW_RECORDS_INVALID, retryable: false, notSigned: true });
    expect(await deps.runCleanup(["x"], { onStage: () => {} })).toEqual({
      status: "failed", error: "Local harvest account records need verification before cleanup can continue." });
    expect(cleanupBatch).not.toHaveBeenCalled();
    expect(prepares).toBe(0);
  });
  it("tells the page after every Raydium row so the selected position re-reads its records", async () => {
    const onRaydiumSettled = vi.fn();
    const deps = createCompoundAllExecutors({ wallet: signingWallet(), storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }), onRaydiumSettled, confirm: noWait });
    const row = { key: `raydium-clmm:${positionMint}` as const, dex: "raydium-clmm" as const, flow: "native-harvest" as const, positionId: positionMint,
      partToWallet: false, selected: true, status: "preparing" as const, attempts: 1 };
    const outcome = await deps.runRow(row, context());
    expect(outcome.status).toBe("confirm-pending");
    expect(onRaydiumSettled).toHaveBeenCalled();
    if (outcome.status !== "confirm-pending") throw new Error("expected confirm-pending");
    expect((await outcome.release).status).toBe("done");
    expect(onRaydiumSettled).toHaveBeenCalled();
    // The row's own confirmation admits the next one without another check.
    const confirms = requests.filter((url) => url === "/api/compound-confirm").length;
    expect((await settle(await deps.runRow(row, context()))).status).toBe("done");
    expect(requests.filter((url) => url === "/api/compound-confirm").length).toBe(confirms + 1);
  });
  it("a saved attempt on a different position does not block this Raydium row", async () => {
    const fixture = compoundHistoryFixture();
    const { persistCompoundAttempt } = await import("@sofinance/engine/compound-attempt");
    persistCompoundAttempt(window.localStorage, fixture.attempt);
    const deps = createCompoundAllExecutors({ wallet: signingWallet(), storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }), confirm: noWait });
    const row = { key: `raydium-clmm:${positionMint}` as const, dex: "raydium-clmm" as const, flow: "native-harvest" as const, positionId: positionMint,
      partToWallet: false, selected: true, status: "preparing" as const, attempts: 1 };
    const outcome = await deps.runRow(row, context());
    expect(outcome.status).toBe("confirm-pending");
    if (outcome.status !== "confirm-pending") throw new Error("expected confirm-pending");
    expect((await outcome.release).status).toBe("done");
    expect(prepares).toBe(1);
  });

  it("returns confirm-pending after the send so the next row can prepare while this one confirms", async () => {
    const deps = createCompoundAllExecutors({ wallet: signingWallet(), storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }), confirm: noWait });
    const row = { key: `raydium-clmm:${positionMint}` as const, dex: "raydium-clmm" as const, flow: "native-harvest" as const, positionId: positionMint,
      partToWallet: false, selected: true, status: "preparing" as const, attempts: 1 };
    const outcome = await deps.runRow(row, context());
    expect(outcome.status).toBe("confirm-pending");
    if (outcome.status !== "confirm-pending") throw new Error("expected confirm-pending");
    expect("signature" in outcome && outcome.signature).toBeTruthy();
    expect((await outcome.release).status).toBe("done");
  });

  it("the cleanup row hands the existing cleanup batch only this run's saved receipts", async () => {

    const fixture = compoundHistoryFixture();
    const other = { ...fixture.attempt, signature: bs58.encode(new Uint8Array(64).fill(3)),
      summary: { ...fixture.attempt.summary, compoundAccounts: fixture.attempt.summary.compoundAccounts.map((account, i) => ({ ...account, address: testKeypair(40 + i).publicKey.toBase58() })) as typeof fixture.attempt.summary.compoundAccounts } };
    const { persistCompoundAttempt } = await import("@sofinance/engine/compound-attempt");
    persistCompoundAttempt(window.localStorage, fixture.attempt); persistCompoundAttempt(window.localStorage, other);
    const cleanupBatch = vi.fn(async () => ({ status: "done" as const }));
    const deps = createCompoundAllExecutors({ wallet: signingWallet(), storage: window.localStorage, descriptorFor: () => null, cleanupBatch });
    expect(await deps.runCleanup([fixture.attempt.signature], { onStage: () => {} })).toEqual({ status: "done" });
    expect(cleanupBatch).toHaveBeenCalledTimes(1);
    expect((cleanupBatch.mock.calls[0] as unknown as [{ sourceSignature: string }[]])[0].map((r) => r.sourceSignature)).toEqual([fixture.attempt.signature]);
    cleanupBatch.mockClear();
    expect(await deps.runCleanup(["unknown-signature"], { onStage: () => {} })).toEqual({ status: "done" });
    expect(cleanupBatch).not.toHaveBeenCalled();
  });
});

describe("rowFailureOf", () => {
  it("maps every pipeline failure kind to a row outcome", async () => {
    const { rowFailureOf } = await import("./compound-all-executors");
    const { TxRunError, TxNotLandedError } = await import("@/lib/tx-pipeline");
    const rejection = Object.assign(new Error("User rejected the request."), { code: 4001 });
    expect(rowFailureOf(new TxRunError("rejected", "m", false, null), false)).toMatchObject({ status: "rejected", retryable: true });
    expect(rowFailureOf(new TxRunError("not-sent", "m", false, new TxNotLandedError(true, rejection)), false)).toMatchObject({ status: "rejected", retryable: true });
    expect(rowFailureOf(new TxRunError("expired", "m", true, null), false)).toMatchObject({ status: "expired", retryable: true });
    expect(rowFailureOf(new TxRunError("not-sent", "m", true, null), false)).toMatchObject({ status: "failed", retryable: true, notSigned: true });
    expect(rowFailureOf(new TxRunError("failed", "m", true, null), false)).toMatchObject({ status: "failed", retryable: true });
    expect(rowFailureOf(new TxRunError("unknown", "m", false, null), false)).toMatchObject({ status: "failed", retryable: false });
    expect(rowFailureOf(new Error("prepare broke"), true)).toMatchObject({ status: "failed", retryable: true, notSigned: true });
    expect(rowFailureOf(new Error("after send"), false)).toMatchObject({ status: "failed", retryable: false });
  });
  it("honors the pipeline's retryable: a pending cancel check and new terms offer no Retry", async () => {
    const { rowFailureOf } = await import("./compound-all-executors");
    const { TxRunError, TxCancelCheckPendingError } = await import("@/lib/tx-pipeline");
    expect(rowFailureOf(new TxCancelCheckPendingError(), true)).toMatchObject({ status: "failed", retryable: false, notSigned: true });
    expect(rowFailureOf(new TxRunError("not-sent", "New terms", false, null), true)).toMatchObject({ status: "failed", retryable: false, notSigned: true });
    expect(rowFailureOf(new TxRunError("expired", "m", false, null), false)).toMatchObject({ status: "expired", retryable: false });
    expect(rowFailureOf(new TxRunError("failed", "m", false, null), false)).toMatchObject({ status: "failed", retryable: false });
  });
  it("a non-explicit wallet cancel (walletRejected === false) is Skip only and is not labelled a rejection: the send may still land", async () => {
    const { rowFailureOf } = await import("./compound-all-executors");
    const { TxRunError, TxWalletCancelledError, COULDNT_SEND_TITLE } = await import("@/lib/tx-pipeline");
    const cancelled = new TxWalletCancelledError(new Error("Wallet disconnected"), new Promise(() => {}));
    expect(cancelled.walletRejected).toBe(false);
    expect(cancelled.message.startsWith(COULDNT_SEND_TITLE)).toBe(true);
    const wrapped = new TxRunError("rejected", cancelled.message, false, cancelled);
    expect(rowFailureOf(wrapped, false)).toEqual({ status: "failed", error: cancelled.message, retryable: false, outcomeUnconfirmed: true, couldntSend: true });
    expect(rowFailureOf(cancelled, false)).toEqual({ status: "failed", error: cancelled.message, retryable: false, outcomeUnconfirmed: true, couldntSend: true });
    // An explicit "no" is still a retryable rejected row (PM review of #536, (a)).
    const rejected = new TxWalletCancelledError(Object.assign(new Error("User rejected the request."), { code: 4001 }), new Promise(() => {}));
    expect(rejected.walletRejected).toBe(true);
    expect(rowFailureOf(new TxRunError("rejected", rejected.message, false, rejected), false))
      .toMatchObject({ status: "rejected", retryable: true });
  });
  it("sets outcomeUnconfirmed from the error type, not from the message text", async () => {
    const { rowFailureOf } = await import("./compound-all-executors");
    const { TxRunError, TxVoidUnconfirmedError, TxLandedUnknownError } = await import("@/lib/tx-pipeline");
    const voided = new TxVoidUnconfirmedError("sig");
    expect(rowFailureOf(voided, false)).toEqual({ status: "failed", error: voided.message, retryable: false, outcomeUnconfirmed: true });
    expect(rowFailureOf(new TxRunError("unknown", voided.message, false, voided), false))
      .toEqual({ status: "failed", error: voided.message, retryable: false, outcomeUnconfirmed: true });
    const unknown = new TxLandedUnknownError("sig");
    expect(rowFailureOf(unknown, false)).toMatchObject({ status: "failed", retryable: false, outcomeUnconfirmed: true, couldntSend: true });
    expect(rowFailureOf(new TxRunError("unknown", unknown.message, false, unknown), false))
      .toMatchObject({ status: "failed", retryable: false, outcomeUnconfirmed: true, couldntSend: true });
    // A message that looks unconfirmed, from an ordinary error, must not set the flag.
    expect(rowFailureOf(new Error("This compound is still confirming."), false))
      .toEqual({ status: "failed", error: "This compound is still confirming.", retryable: false });
  });
});

describe("detachChecking (Compound all Phase A)", () => {
  const walletError = () => ({
    address: walletAddress,
    signTransaction: vi.fn(async () => { throw Object.assign(new Error("Wallet disconnected"), { code: 400 }); }),
  });

  it("returns check-pending immediately when the wallet errors and the landed lookup has not answered", async () => {
    const pending = new Promise<Response>(() => {});
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => String(url) === "/api/tx-landed" ? pending : base(url, init));
    const started = Date.now();
    const outcome = await compoundRaydiumPosition({
      wallet: walletError(), positionMint, storage: window.localStorage, context: context(), confirm: noWait,
      detachChecking: true, check: { windowMs: 20_000, sleep: () => new Promise(() => {}) },
    });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(outcome.status).toBe("check-pending");
    expect(stages).toContain("checking");
    expect(window.localStorage.getItem(compoundAttemptKey(walletAddress, positionMint))).toBeNull();
  });

  it("after the 20 s window the release is Couldn't send / unconfirmed, Skip only, and does not save an attempt", async () => {
    const pending = new Promise<Response>(() => {});
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => String(url) === "/api/tx-landed" ? pending : base(url, init));
    let endWindow: () => void = () => {};
    const outcome = await compoundRaydiumPosition({
      wallet: walletError(), positionMint, storage: window.localStorage, context: context(), confirm: noWait,
      detachChecking: true, check: { windowMs: 20_000, sleep: () => new Promise<void>((resolve) => { endWindow = resolve; }) },
    });
    expect(outcome.status).toBe("check-pending");
    endWindow();
    if (outcome.status !== "check-pending") throw new Error("expected check-pending");
    await expect(outcome.release).resolves.toMatchObject({
      status: "failed", retryable: false, outcomeUnconfirmed: true, couldntSend: true,
    });
    expect(window.localStorage.getItem(compoundAttemptKey(walletAddress, positionMint))).toBeNull();
  });

  it("a landing inside the window confirms that signature (no second prepare) and saves the attempt", async () => {
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url) === "/api/tx-landed") return Response.json({ status: "landed", signature: bs58.encode(new Uint8Array(64).fill(3)) });
      return base(url, init);
    });
    const outcome = await compoundRaydiumPosition({
      wallet: walletError(), positionMint, storage: window.localStorage, context: context(), confirm: noWait,
      detachChecking: true, check: { windowMs: 20_000, sleep: () => new Promise(() => {}) },
    });
    expect(outcome.status).toBe("check-pending");
    if (outcome.status !== "check-pending") throw new Error("expected check-pending");
    const landedSig = bs58.encode(new Uint8Array(64).fill(3));
    await expect(outcome.release).resolves.toEqual({ status: "done", signature: landedSig });
    expect(loadCompoundAttempt(window.localStorage, walletAddress, positionMint).attempt).toMatchObject({ signature: landedSig, positionMint });
    expect(requests.filter((url) => url === "/api/compound-prepare")).toHaveLength(1);
    expect(requests).toContain("/api/compound-confirm");
  });
});


describe("fee-payer SOL budget gate", () => {
  const descriptor = dexDescriptors.descriptorFor("meteora-dlmm")!;
  const plenty = 1_000_000_000n;
  /** What the server's compound prepare reports as the wallet's SOL; undefined omits the field. */
  let reportedLamports: string | undefined;
  const registryRow = (id: string): CompoundAllRow => ({
    key: `meteora-dlmm:${id}` as const, dex: "meteora-dlmm", flow: "registry", positionId: id,
    partToWallet: false, selected: true, status: "preparing", attempts: 1,
  });
  const raydiumRow = (mint = positionMint): CompoundAllRow => ({
    key: `raydium-clmm:${mint}` as const, dex: "raydium-clmm", flow: "native-harvest", positionId: mint,
    partToWallet: false, selected: true, status: "preparing", attempts: 1,
  });
  const executors = (wallet: TxWallet, getFeePayerLamports?: () => Promise<bigint>) =>
    createCompoundAllExecutors({ wallet, storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }), confirm: noWait, ...(getFeePayerLamports ? { getFeePayerLamports } : {}) });
  function stepResponse() {
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: testKeypair(1).publicKey, recentBlockhash: BLOCKHASH, instructions: [] }).compileToV0Message());
    return { step: 1, of: 1, done: true, label: "Claim the position's fees and add them back into it.",
      ...(reportedLamports !== undefined ? { walletLamports: reportedLamports } : {}),
      prepared: { kind: "solana-tx", transaction: Buffer.from(tx.serialize()).toString("base64"), lastValidBlockHeight: 150, positionMint: "met1",
        sendPermit: "s", landedPermit: "l" } };
  }
  beforeEach(() => {
    reportedLamports = plenty.toString();
    browserRpc.rpcConnection.mockClear();
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (url === "/api/dex/meteora-dlmm/compound") { requests.push(String(url)); return Response.json(stepResponse()); }
      return base(url, init);
    });
  });
  /** Everything the row asked the network for went to this app's own routes: no browser RPC, no public mainnet endpoint. */
  const noBrowserRpc = () => {
    expect(browserRpc.rpcConnection).not.toHaveBeenCalled();
    expect(requests.every((url) => url.startsWith("/api/"))).toBe(true);
  };

  it("refuses to prompt when the fee-payer balance is unknown", async () => {
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const res = await base(url, init);
      if (url === "/api/compound-prepare") {
        const body = await res.clone().json();
        const summary = { ...body.summary };
        delete summary.walletLamports;
        return Response.json({ ...body, summary });
      }
      return res;
    });
    const wallet = signingWallet();
    const deps = executors(wallet, async () => { throw new Error("rpc down"); });
    const outcome = await settle(await deps.runRow(raydiumRow(), context()));
    expect(outcome).toMatchObject({ status: "failed", error: SOL_BALANCE_UNKNOWN, retryable: true, notSigned: true });
    expect(wallet.sign).not.toHaveBeenCalled();
    expect(requests).not.toContain("/api/tx-send");
  });

  it("a Meteora-first row gates on the walletLamports its prepare returns, and refuses before signing when SOL is short", async () => {
    reportedLamports = "1000";
    const wallet = signingWallet();
    const deps = executors(wallet);
    const outcome = await settle(await deps.runRow(registryRow("first"), context()));
    // Refused inside runTx's prepare step, so the pipeline may append "Nothing was sent."; the budget sentence itself is unchanged.
    expect(outcome).toMatchObject({ status: "failed", error: expect.stringContaining(INSUFFICIENT_SOL_FOR_BATCH), retryable: true, notSigned: true });
    expect(wallet.sign).not.toHaveBeenCalled();
    expect(requests).toContain("/api/dex/meteora-dlmm/compound");
    expect(requests).not.toContain("/api/tx-send");
    noBrowserRpc();
  });

  it("a Meteora-first row with enough server-reported SOL is allowed to prompt, without any browser balance read", async () => {
    const wallet = signingWallet();
    const outcome = await compoundRegistryPosition({ wallet, descriptor, positionKey: "meteora-dlmm:ok", storage: window.localStorage,
      context: context(), simulate: async () => ({ ok: true }), poll: async () => "confirmed", reserves: new Map() });
    expect(outcome.status).toBe("done");
    expect(wallet.sign).toHaveBeenCalled();
    expect(requests).toContain("/api/tx-send");
    noBrowserRpc();
  });

  it.each([["missing", undefined], ["not a number", "lots"], ["negative", "-5"]] as const)(
    "a compound prepare whose walletLamports is %s refuses to prompt with the unknown-balance message", async (_name, reported) => {
      reportedLamports = reported;
      const wallet = signingWallet();
      const reserves = new Map<string, ReturnType<typeof solBudgetFromNetworkFee>>();
      const outcome = await compoundRegistryPosition({ wallet, descriptor, positionKey: "meteora-dlmm:unk", storage: window.localStorage,
        context: context(), simulate: async () => ({ ok: true }), poll: async () => "confirmed", reserves });
      expect(outcome).toMatchObject({ status: "failed", error: SOL_BALANCE_UNKNOWN, retryable: true, notSigned: true });
      expect(wallet.sign).not.toHaveBeenCalled();
      expect(requests).not.toContain("/api/tx-send");
      expect(reserves.size).toBe(0);
      noBrowserRpc();
    });

  it("a later sim that already reflects A's landing does not refuse C after A confirms", async () => {
    const prepared = raydiumCompoundPrepared(positionMint);
    const slice = solBudgetFromCompoundSummary(prepared.summary);
    const neededOne = solBudgetNeededLamports([slice]);
    const afterA = neededOne; // C's fresh balance once A's debit is on-chain
    const start = afterA + BigInt(solBudgetDebitLamports(slice));
    const mintB = testKeypair(81).publicKey.toBase58();
    const mintC = testKeypair(82).publicKey.toBase58();
    const lamportsFor = (mint: string) => mint === positionMint ? start : afterA;
    let holdA = true;
    let releaseA!: () => void;
    const aHeld = new Promise<void>((resolve) => { releaseA = resolve; });
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (url === "/api/compound-confirm" && holdA) await aHeld;
      const res = await base(url, init);
      if (url === "/api/compound-prepare") {
        const request = JSON.parse(String(init?.body || "{}")) as { positionMint?: string };
        const body = await res.clone().json();
        const mint = request.positionMint ?? body.summary?.positionMint ?? positionMint;
        return Response.json({ ...body, summary: { ...body.summary, walletLamports: lamportsFor(mint).toString() } });
      }
      return res;
    });
    const wallet = signingWallet();
    const deps = executors(wallet, async () => start);
    const first = await deps.runRow(raydiumRow(positionMint), context());
    expect(first.status).toBe("confirm-pending");
    if (first.status !== "confirm-pending") throw new Error("expected confirm-pending");
    expect(wallet.sign).toHaveBeenCalledTimes(1);
    // B's sim already shows the lower post-A balance while A's reserve is still held. A brief double
    // count may refuse B; that is acceptable. After A confirms, the reserve is only dropped.
    const mid = await settle(await deps.runRow(raydiumRow(mintB), context()));
    expect(mid).toMatchObject({ status: "failed", error: INSUFFICIENT_SOL_FOR_BATCH, retryable: true, notSigned: true });
    expect(wallet.sign).toHaveBeenCalledTimes(1);
    holdA = false;
    releaseA();
    expect((await first.release).status).toBe("done");
    const third = await deps.runRow(raydiumRow(mintC), context());
    expect(third.status).toBe("confirm-pending");
    if (third.status !== "confirm-pending") throw new Error("expected C to be allowed");
    expect(wallet.sign).toHaveBeenCalledTimes(2);
    expect((await third.release).status).toBe("done");
  });

  it("releasing a not-landed or failed reserve does not reduce the budget for the next row", async () => {
    const prepared = raydiumCompoundPrepared(positionMint);
    const neededOne = solBudgetNeededLamports([solBudgetFromCompoundSummary(prepared.summary)]);
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const res = await base(url, init);
      if (url === "/api/compound-prepare") {
        const body = await res.clone().json();
        return Response.json({ ...body, summary: { ...body.summary, walletLamports: neededOne.toString() } });
      }
      return res;
    });
    confirmReply = (signature) => ({ signature, status: "failed", chainStatus: "failed", state: null });
    const wallet = signingWallet();
    const deps = executors(wallet, async () => neededOne);
    const first = await deps.runRow(raydiumRow(positionMint), context());
    expect(first.status).toBe("confirm-pending");
    if (first.status !== "confirm-pending") throw new Error("expected confirm-pending");
    expect((await first.release).status).toBe("failed");
    confirmReply = (signature) => ({ signature, status: "success", chainStatus: "success", state: null });
    const mint2 = testKeypair(81).publicKey.toBase58();
    const second = await deps.runRow(raydiumRow(mint2), context());
    expect(second.status).toBe("confirm-pending");
    if (second.status !== "confirm-pending") throw new Error("expected the next row to be allowed");
    expect(wallet.sign).toHaveBeenCalledTimes(2);
    expect((await second.release).status).toBe("done");
  });

  it("reserves ATA rent for each of two overlapping registry rows instead of collapsing a shared placeholder", async () => {
    const fee = COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX;
    const firstSlice = solBudgetFromNetworkFee(fee, 1, "meteora-dlmm:a");
    const secondSlice = solBudgetFromNetworkFee(fee, 1, "meteora-dlmm:b");
    const neededBoth = solBudgetNeededLamports([firstSlice, secondSlice]);
    const collapsed = solBudgetNeededLamports([firstSlice, solBudgetFromNetworkFee(fee, 1, firstSlice.ataRents[0]!.address)]);
    expect(neededBoth).toBeGreaterThan(collapsed);
    const balance = neededBoth - 1n;
    expect(balance).toBeGreaterThanOrEqual(collapsed);
    expect(balance).toBeGreaterThanOrEqual(solBudgetNeededLamports([firstSlice]));

    reportedLamports = balance.toString();
    const reserves = new Map<string, ReturnType<typeof solBudgetFromNetworkFee>>();
    let releaseFirst!: () => void;
    const hang: Promise<TxChainStatus> = new Promise((resolve) => { releaseFirst = () => resolve("confirmed"); });
    const wallet = signingWallet();
    const first = await compoundRegistryPosition({ wallet, descriptor, positionKey: "meteora-dlmm:a", storage: window.localStorage,
      context: context(), simulate: async () => ({ ok: true }), poll: () => hang, overlapConfirm: true,
      reserves });
    expect(first.status).toBe("confirm-pending");
    expect(reserves.size).toBe(1);
    expect(wallet.sign).toHaveBeenCalledTimes(1);

    const secondWallet = signingWallet();
    const second = await compoundRegistryPosition({ wallet: secondWallet, descriptor, positionKey: "meteora-dlmm:b", storage: window.localStorage,
      context: context(), simulate: async () => ({ ok: true }), poll: async () => "confirmed", overlapConfirm: true,
      reserves });
    expect(second).toMatchObject({ status: "failed", error: expect.stringContaining(INSUFFICIENT_SOL_FOR_BATCH), retryable: true, notSigned: true });
    expect(secondWallet.sign).not.toHaveBeenCalled();
    expect(reserves.size).toBe(1);
    releaseFirst();
    if (first.status === "confirm-pending") expect((await first.release).status).toBe("done");
  });
});

describe("multi-position compound-all across Raydium and registry DEXes", () => {
  const plenty = "1000000000";
  const registryDexes = ["meteora-dlmm", "orca-whirlpool", "byreal-clmm"] as const;
  function registryStep(positionMint: string) {
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: testKeypair(1).publicKey, recentBlockhash: BLOCKHASH, instructions: [] }).compileToV0Message());
    return { step: 1, of: 1, done: true, label: "Claim the position's fees and add them back into it.", walletLamports: plenty,
      prepared: { kind: "solana-tx", transaction: Buffer.from(tx.serialize()).toString("base64"), lastValidBlockHeight: 150, positionMint,
        sendPermit: "s", landedPermit: "l" } };
  }
  const raydiumRow = (mint = positionMint): CompoundAllRow => ({
    key: `raydium-clmm:${mint}` as const, dex: "raydium-clmm", flow: "native-harvest", positionId: mint,
    partToWallet: false, selected: true, status: "preparing", attempts: 1,
  });
  const registryRow = (dex: typeof registryDexes[number], id: string): CompoundAllRow => ({
    key: `${dex}:${id}` as CompoundAllRow["key"], dex, flow: "registry", positionId: id,
    partToWallet: false, selected: true, status: "preparing", attempts: 1,
  });
  const executors = (wallet: TxWallet) =>
    createCompoundAllExecutors({ wallet, storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }), confirm: noWait });

  beforeEach(() => {
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const href = String(url);
      if (href === "/api/transaction-finality") { requests.push(href); return Response.json({ status: "confirmed" }); }
      if (href === "/api/tx-simulate") { requests.push(href); return Response.json({ ok: true }); }
      const registry = registryDexes.find((dex) => href === `/api/dex/${dex}/compound`);
      if (registry) {
        requests.push(href);
        const body = JSON.parse(String(init?.body || "{}")) as { positionKey?: string };
        return Response.json(registryStep(body.positionKey?.split(":")[1] ?? registry));
      }
      return base(url, init);
    });
  });

  it("compounds Raydium, Meteora, Orca and Byreal rows end to end on the shared runTx path", async () => {
    const wallet = signingWallet();
    const deps = executors(wallet);
    const rows = [raydiumRow(), registryRow("meteora-dlmm", "met-a"), registryRow("orca-whirlpool", "orc-a"), registryRow("byreal-clmm", "byr-a")];
    const outcomes = [];
    for (const row of rows) outcomes.push(await settle(await deps.runRow(row, context())));
    expect(outcomes.map((outcome) => outcome.status)).toEqual(["done", "done", "done", "done"]);
    expect(wallet.sign).toHaveBeenCalledTimes(4);
    expect(requests).toContain("/api/compound-prepare");
    expect(requests).toContain("/api/compound-confirm");
    expect(requests).toContain("/api/dex/meteora-dlmm/compound");
    expect(requests).toContain("/api/dex/orca-whirlpool/compound");
    expect(requests).toContain("/api/dex/byreal-clmm/compound");
    expect(requests.filter((url) => url === "/api/tx-send")).toHaveLength(4);
    const raydiumPrepare = JSON.parse(String(vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/compound-prepare")![1]!.body));
    expect(raydiumPrepare).toEqual({ wallet: walletAddress, positionMint, sourceSignatures: [] });
    expect(loadCompoundAttempt(window.localStorage, walletAddress, positionMint).attempt).toMatchObject({ kind: "compound", positionMint });
  });

  it("a Raydium row in flight reserves SOL so a later Meteora row is refused before signing when the shared budget is short", async () => {
    const prepared = raydiumCompoundPrepared(positionMint);
    const raySlice = solBudgetFromCompoundSummary(prepared.summary);
    const metSlice = solBudgetFromNetworkFee(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX, 1, "meteora-dlmm:short");
    const neededBoth = solBudgetNeededLamports([raySlice, metSlice]);
    const short = neededBoth - 1n;
    expect(short).toBeGreaterThanOrEqual(solBudgetNeededLamports([raySlice]));
    let holdConfirm = true;
    let releaseConfirm!: () => void;
    const held = new Promise<void>((resolve) => { releaseConfirm = resolve; });
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (url === "/api/compound-confirm" && holdConfirm) await held;
      const res = await base(url, init);
      if (url === "/api/compound-prepare") {
        const body = await res.clone().json();
        return Response.json({ ...body, summary: { ...body.summary, walletLamports: short.toString() } });
      }
      if (String(url) === "/api/dex/meteora-dlmm/compound") {
        const body = await res.clone().json();
        return Response.json({ ...body, walletLamports: short.toString() });
      }
      return res;
    });
    const wallet = signingWallet();
    const deps = executors(wallet);
    const first = await deps.runRow(raydiumRow(), context());
    expect(first.status).toBe("confirm-pending");
    expect(wallet.sign).toHaveBeenCalledTimes(1);
    const second = await settle(await deps.runRow(registryRow("meteora-dlmm", "short"), context()));
    expect(second).toMatchObject({ status: "failed", error: expect.stringContaining(INSUFFICIENT_SOL_FOR_BATCH), retryable: true, notSigned: true });
    expect(wallet.sign).toHaveBeenCalledTimes(1);
    holdConfirm = false;
    releaseConfirm();
    if (first.status !== "confirm-pending") throw new Error("expected confirm-pending");
    expect((await first.release).status).toBe("done");
  });

  it("a registry wallet interrupt returns check-pending and a landing inside the window confirms without a second prepare", async () => {
    const descriptor = dexDescriptors.descriptorFor("orca-whirlpool")!;
    const walletError = {
      address: walletAddress,
      signTransaction: vi.fn(async () => { throw Object.assign(new Error("Wallet disconnected"), { code: 400 }); }),
    };
    const landed = bs58.encode(new Uint8Array(64).fill(5));
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url) === "/api/tx-landed") return Response.json({ status: "landed", signature: landed });
      return base(url, init);
    });
    const poll = vi.fn(async () => "confirmed" as const);
    const outcome = await compoundRegistryPosition({
      wallet: walletError, descriptor, positionKey: "orca-whirlpool:orc-int", storage: window.localStorage, context: context(),
      simulate: async () => ({ ok: true }), poll, detachChecking: true, check: { windowMs: 20_000, sleep: () => new Promise(() => {}) },
    });
    expect(outcome.status).toBe("check-pending");
    expect(stages).toContain("checking");
    if (outcome.status !== "check-pending") throw new Error("expected check-pending");
    await expect(outcome.release).resolves.toEqual({ status: "done", signature: landed });
    expect(poll).toHaveBeenCalledWith(expect.objectContaining({ signature: landed, lastValidBlockHeight: 150 }));
    expect(requests.filter((url) => url === "/api/dex/orca-whirlpool/compound")).toHaveLength(1);
  });

  it("after a Raydium wallet interrupt the next Byreal row still compounds on the shared runner", async () => {
    const pending = new Promise<Response>(() => {});
    const base = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => String(url) === "/api/tx-landed" ? pending : base(url, init));
    const rayWallet = {
      address: walletAddress,
      signTransaction: vi.fn(async () => { throw Object.assign(new Error("Wallet disconnected"), { code: 400 }); }),
    };
    const deps = createCompoundAllExecutors({ wallet: rayWallet, storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }), confirm: noWait });
    const interrupted = await deps.runRow(raydiumRow(), context());
    expect(interrupted.status).toBe("check-pending");
    const byrealWallet = signingWallet();
    const next = createCompoundAllExecutors({ wallet: byrealWallet, storage: window.localStorage, descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
      cleanupBatch: async () => ({ status: "done" }), confirm: noWait });
    expect((await settle(await next.runRow(registryRow("byreal-clmm", "byr-b"), context()))).status).toBe("done");
    expect(byrealWallet.sign).toHaveBeenCalledTimes(1);
    expect(requests).toContain("/api/dex/byreal-clmm/compound");
  });
});

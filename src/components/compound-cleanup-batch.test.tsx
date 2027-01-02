// @vitest-environment happy-dom
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { useCompoundController } from "./use-compound-controller";
import { useCleanupBatchController } from "./use-cleanup-batch-controller";
import { useWalletConnection } from "./wallet-connection";
import { compoundAttemptKey, compoundReceiptsKey, persistCompoundAttempt, persistCompoundReceipt, type CompoundAttempt, type CompoundReceipt } from "@sofinance/engine/compound-attempt";
import { cleanupBatchKey } from "@/lib/compound-cleanup-batch-attempt";
import { CLEANUP_CHAIN_FAILED, CLEANUP_EXPIRED } from "@/lib/cleanup-outcome";
import { compoundHistoryFixture } from "@sofinance/engine/test-support/compound-history-fixture";
import { testKeypair } from "@/lib/test-support/send-fixtures";
import type { CompoundAccount } from "@sofinance/engine/compound-types";
const mocks = vi.hoisted(() => ({ sign: vi.fn(), signAll: vi.fn(), capture: vi.fn() }));
vi.mock("@/lib/sentry/capture", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/sentry/capture")>()), captureCleanupFailure: mocks.capture }));
vi.mock("./wallet-connection", () => ({ useWalletConnection: () => ({ address: wallet, connected: !!wallet,
  signTransaction: mocks.sign, signAllTransactions: supported ? mocks.signAll : undefined }) }));
let wallet: string | undefined, supported: boolean;
let controller: ReturnType<typeof useCompoundController>, root: Root, container: HTMLDivElement;
let fixture: ReturnType<typeof compoundHistoryFixture>, fetchMock: Mock<(url: string, init: RequestInit) => Promise<Response>>;
let chunkSize: number, result: "pending" | "success" | "manual-review" | "failed" | "expired", failures: number, broadcasts: string[];
const receipt = (index: number): CompoundReceipt => ({ wallet: fixture.wallet, positionMint: fixture.state.positionMint,
  sourceSignature: bs58.encode(new Uint8Array(64).fill(9 + index)), compoundAccounts: fixture.attempt.summary.compoundAccounts.map((account, leg) => ({ ...account,
    address: testKeypair(30 + index * 2 + leg).publicKey.toBase58() })) as CompoundReceipt["compoundAccounts"] });
function Harness() {
  const value = useCompoundController({ wallet, positionMint: fixture.state.positionMint, externalBlocked: false });
  useLayoutEffect(() => { controller = value; }); return null;
}
const render = async () => { await act(async () => root.render(createElement(Harness))); await act(async () => { await vi.advanceTimersByTimeAsync(1); }); };
function prepared(accounts: CompoundAccount[]) {
  const transactions = [];
  for (let index = 0; index < accounts.length; index += chunkSize) {
    const sources = accounts.slice(index, index + chunkSize);
    const summary = { operation: "recovery", wallet: fixture.wallet, simulated: true, feeLamports: 5000, sizeBytes: 500,
      expiresAt: Date.now() + 60_000, blockhash: fixture.attempt.summary.blockhash, lastValidBlockHeight: 150,
      compoundAccounts: sources.map(account => ({ ...account, amount: "1", decimals: 6, destination: testKeypair(100).publicKey.toBase58(), sourceLamports: account.rentLamports })) };
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: testKeypair(1).publicKey, recentBlockhash: summary.blockhash,
      instructions: [SystemProgram.transfer({ fromPubkey: testKeypair(1).publicKey, toPubkey: new PublicKey(sources[0]!.address), lamports: 0 })] }).compileToV0Message());
    transactions.push({ summary, permit: "test-permit", unsignedTransaction: Buffer.from(tx.serialize()).toString("base64") });
  }
  return { wallet: fixture.wallet, alreadyClosed: [], transactions };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); window.localStorage.clear();
  fixture = compoundHistoryFixture(); wallet = fixture.wallet; supported = true; chunkSize = 64; result = "success"; failures = 0; broadcasts = [];
  mocks.sign.mockReset(); mocks.signAll.mockReset(); mocks.capture.mockReset();
  mocks.sign.mockImplementation(async (tx: VersionedTransaction) => { tx.sign([testKeypair(1)]); return tx; });
  mocks.signAll.mockImplementation(async (txs: VersionedTransaction[]) => txs.map(tx => { tx.sign([testKeypair(1)]); return tx; }));
  fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (url === "/api/compound-state") return Response.json(fixture.state);
    if (url === "/api/compound-cleanup-prepare") return Response.json(prepared(body.compoundAccounts));
    if (url === "/api/compound-cleanup-refresh") return Response.json({ wallet: body.wallet, alreadyClosed: body.alreadyClosed ?? [],
      transactions: body.transactions, blockhashFetchedAt: Date.now() });
    if (url === "/api/compound-cleanup-broadcast") {
      const tx = VersionedTransaction.deserialize(Buffer.from(body.signedTransaction, "base64")), signature = bs58.encode(tx.signatures[0]!);
      const record = JSON.parse(window.localStorage.getItem(cleanupBatchKey(fixture.wallet))!);
      expect(record.transactions).toHaveLength(Math.ceil(record.receipts.length * 2 / chunkSize));
      expect(record.transactions.every((item: { signature?: string }) => !!item.signature)).toBe(true);
      broadcasts.push(signature); return Response.json({ signature, rebroadcastPermit: `rp-${signature}` });
    }
    if (url === "/api/compound-cleanup-confirm") {
      if (failures-- > 0) throw new DOMException("Fetch is aborted", "AbortError");
      return Response.json({ signature: body.signature, status: result, chainStatus: result === "manual-review" ? "unknown" : result });
    }
    throw new Error(`Unexpected ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock); container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const seed = (count = 3) => { for (let index = 0; index < count; index++) persistCompoundReceipt(window.localStorage, receipt(index)); };
const flush = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(1); }); };
describe("one-approval batch cleanup", () => {
  it.each([1, 2].flatMap(chunks => ["prepare", "sign"].flatMap(phase => [false, true].map(revoke => ({ chunks, phase, revoke })))))
  ("rechecks recovery admission after $phase with $chunks chunks, revoked=$revoke", async ({ chunks, phase, revoke }) => {
    seed(); chunkSize = chunks === 1 ? 64 : 2;
    const source = receipt(0);
    const recovery: CompoundAttempt = { ...fixture.attempt, kind: "recovery", sourceSignature: source.sourceSignature,
      summary: { ...prepared(source.compoundAccounts).transactions[0]!.summary, operation: "recovery", simulated: true } };
    persistCompoundAttempt(localStorage, recovery);
    const savedAttempt = localStorage.getItem(compoundAttemptKey(fixture.wallet, fixture.attempt.positionMint));
    const handler = fetchMock.getMockImplementation()!;
    const confirmed = () => Response.json({ signature: recovery.signature, status: "success", chainStatus: "success", state: null });
    fetchMock.mockImplementation((url, init) => url === "/api/compound-confirm" ? Promise.resolve(confirmed()) : handler(url, init));
    await render();
    await act(async () => { controller.retryReconcile(); });
    expect(controller.canCleanup).toBe(true);
    expect(controller.receipts).toEqual([receipt(1), receipt(2)]);
    let releaseConfirm!: (response: Response) => void;
    let releasePrepare!: (response: Response) => void;
    let releaseSigned!: () => void;
    const batchPrepared = prepared(controller.receipts.flatMap(item => item.compoundAccounts));
    fetchMock.mockImplementation((url, init) => {
      if (url === "/api/compound-confirm") return new Promise<Response>(resolve => { releaseConfirm = resolve; });
      if (url === "/api/compound-cleanup-prepare" && phase === "prepare") return new Promise<Response>(resolve => { releasePrepare = resolve; });
      return handler(url, init);
    });
    if (phase === "sign") {
      mocks.sign.mockImplementation((tx: VersionedTransaction) => new Promise(resolve => {
        releaseSigned = () => { tx.sign([testKeypair(1)]); resolve(tx); };
      }));
      mocks.signAll.mockImplementation((txs: VersionedTransaction[]) => new Promise(resolve => {
        releaseSigned = () => { txs.forEach(tx => tx.sign([testKeypair(1)])); resolve(txs); };
      }));
    }
    await act(async () => { controller.retryReconcile(); });
    let work!: Promise<void>;
    await act(async () => { work = controller.cleanupAll(); });
    expect(phase === "prepare" ? releasePrepare : releaseSigned).toBeTypeOf("function");
    const storage = localStorage;
    if (revoke) vi.stubGlobal("localStorage", new Proxy(storage, { get(target, property) {
      if (property === "setItem") return (key: string, value: string) => {
        if (key === compoundReceiptsKey(fixture.wallet)) throw new Error("synthetic cleanup write failure");
        target.setItem(key, value);
      };
      return Reflect.get(target, property);
    } }));
    await act(async () => { releaseConfirm(confirmed()); });
    expect(controller.attemptStatus).toBe(revoke ? "pending" : "success");
    expect(controller.confirmation).toMatchObject({ signature: recovery.signature, chainStatus: "success" });
    vi.stubGlobal("localStorage", storage);
    await act(async () => {
      if (phase === "prepare") releasePrepare(Response.json(batchPrepared)); else releaseSigned();
      await work;
    });
    expect(mocks.sign.mock.calls.length + mocks.signAll.mock.calls.length).toBe(revoke && phase === "prepare" ? 0 : 1);
    expect(broadcasts).toHaveLength(revoke ? 0 : chunks);
    expect(localStorage.getItem(compoundAttemptKey(fixture.wallet, fixture.attempt.positionMint))).toBe(savedAttempt);
    if (revoke) {
      expect(localStorage.getItem(cleanupBatchKey(fixture.wallet))).toBeNull();
      expect(controller.receipts).toEqual([receipt(1), receipt(2)]);
      expect(controller.error).toContain("authorization changed");
    }
  });

  it("packs three compound groups into one signed transaction and removes all source receipts", async () => {
    seed(); await render(); await act(async () => { await controller.cleanupAll(); }); await flush();
    expect(mocks.sign).toHaveBeenCalledOnce(); expect(mocks.signAll).not.toHaveBeenCalled(); expect(broadcasts).toHaveLength(1);
    expect(controller.receipts).toHaveLength(0); expect(controller.cleanup?.completed).toBe(3); expect(controller.cleanup?.running).toBe(false);
  });
  it("asks signAllTransactions once for multiple chunks, saves every signature before the first send", async () => {
    seed(); chunkSize = 4; await render(); await act(async () => { await controller.cleanupAll(); }); await flush();
    expect(mocks.signAll).toHaveBeenCalledOnce(); expect(mocks.sign).not.toHaveBeenCalled(); expect(broadcasts).toHaveLength(2);
    expect(controller.cleanup?.completed).toBe(3);
  });
  it("starts every signed chunk before waiting for a slow first broadcast", async () => {
    seed(); chunkSize = 2;
    const handler = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    let release!: (response: Response) => void; let first = true, started = 0;
    fetchMock.mockImplementation(async (url, init) => {
      if (url === "/api/compound-cleanup-broadcast") {
        started++;
        if (first) { first = false; return new Promise<Response>(done => { release = done; }); }
      }
      return handler(url, init);
    });
    await render(); let work!: Promise<void>; await act(async () => { work = controller.cleanupAll(); });
    expect(started).toBe(3); expect(mocks.signAll).toHaveBeenCalledOnce();
    const saved = JSON.parse(window.localStorage.getItem(cleanupBatchKey(fixture.wallet))!);
    await act(async () => { release(Response.json({ signature: saved.transactions[0].signature })); await work; }); await flush();
    expect(controller.cleanup?.completed).toBe(3);
  });
  it("stops before signing when wallet cannot batch sign rather than looping prompts", async () => {
    seed(); chunkSize = 2; supported = false; await render(); await act(async () => { await controller.cleanupAll(); });
    expect(mocks.sign).not.toHaveBeenCalled(); expect(mocks.signAll).not.toHaveBeenCalled(); expect(broadcasts).toHaveLength(0);
    expect(controller.error).toContain("does not support one-approval batch signing");
  });
  it("waits four seconds between unchanged pending checks rather than restarting an immediate poll", async () => {
    seed(); result = "pending"; await render();
    let work!: Promise<void>;
    await act(async () => { work = controller.cleanupAll(); });
    await flush();
    const count = () => fetchMock.mock.calls.filter(([url]) => url === "/api/compound-cleanup-confirm").length;
    expect(count()).toBe(1);
    const saved = window.localStorage.getItem(cleanupBatchKey(fixture.wallet));
    await act(async () => { await vi.advanceTimersByTimeAsync(3_998); }); expect(count()).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(2); }); expect(count()).toBe(2);
    expect(window.localStorage.getItem(cleanupBatchKey(fixture.wallet))).toBe(saved);
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); }); expect(count()).toBe(3);
    expect(mocks.sign).toHaveBeenCalledOnce();
    result = "success";
    await act(async () => { await vi.advanceTimersByTimeAsync(4_000); await work; });
  });
  it("retries an aborted confirmation, clears the stale error, and updates all counters", async () => {
    seed(); failures = 1; await render();
    let work!: Promise<void>;
    await act(async () => { work = controller.cleanupAll(); });
    await flush();
    expect(controller.cleanup?.completed).toBe(0); expect(controller.canCompound).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(4_001); await work; });
    expect(controller.cleanup?.completed).toBe(3); expect(controller.receipts).toHaveLength(0); expect(controller.error).toBe("");
    expect(mocks.sign).toHaveBeenCalledOnce();
  });
  it("restores pending signatures after reload and checks them without signing or broadcasting again", async () => {
    seed(); result = "pending"; await render();
    await act(async () => { void controller.cleanupAll(); });
    await flush();
    const saved = window.localStorage.getItem(cleanupBatchKey(fixture.wallet));
    await act(async () => root.unmount()); root = createRoot(container); result = "success";
    await render(); await flush();
    expect(saved).not.toBeNull(); expect(controller.cleanup?.completed).toBe(3); expect(controller.receipts).toHaveLength(0);
    expect(mocks.sign).toHaveBeenCalledOnce(); expect(broadcasts).toHaveLength(1);
  });
  it("checks the original signature after unknown broadcast result and never requests a duplicate signature", async () => {
    seed(); const handler = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    fetchMock.mockImplementation(async (url, init) => { if (url === "/api/compound-cleanup-broadcast") throw new DOMException("Fetch is aborted", "AbortError"); return handler(url, init); });
    await render(); await act(async () => { await controller.cleanupAll(); }); await flush();
    expect(controller.cleanup?.completed).toBe(3); expect(mocks.sign).toHaveBeenCalledOnce();
  });
  it("requires explicit requery for manual review, then accepts recovered history", async () => {
    seed(); result = "manual-review"; await render(); await act(async () => { await controller.cleanupAll(); }); await flush();
    expect(controller.canCompound).toBe(false); result = "success";
    await act(async () => { controller.retryReconcile(); });
    expect(controller.cleanup?.completed).toBe(3); expect(controller.receipts).toHaveLength(0);
  });
  it("preserves successful chunks and retries only sources rejected before broadcast", async () => {
    seed(); chunkSize = 2;
    const handler = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>; let rejectFirst = true;
    fetchMock.mockImplementation(async (url, init) => {
      if (url === "/api/compound-cleanup-broadcast" && rejectFirst) { rejectFirst = false; return Response.json({ error: "Not sent", sent: false }, { status: 400 }); }
      return handler(url, init);
    });
    await render(); await act(async () => { await controller.cleanupAll(); }); await flush();
    expect(controller.cleanup?.completed).toBe(2); expect(controller.receipts).toHaveLength(1);
    expect(controller.cleanupBatch?.transactions.filter(tx => tx.unsent)).toHaveLength(1);
    await act(async () => { await controller.cleanupAll(); }); await flush();
    expect(controller.receipts).toHaveLength(0); expect(mocks.signAll).toHaveBeenCalledOnce(); expect(mocks.sign).toHaveBeenCalledOnce();
  });
  it("rejects invalid cryptographic signatures before saving or broadcasting", async () => {
    seed(); mocks.sign.mockImplementation(async (tx: VersionedTransaction) => { tx.signatures[0] = new Uint8Array(64).fill(1); return tx; });
    await render(); await act(async () => { await controller.cleanupAll(); });
    expect(controller.error).toContain("invalid cleanup signature"); expect(broadcasts).toHaveLength(0);
    expect(window.localStorage.getItem(cleanupBatchKey(fixture.wallet))).toBeNull();
  });
  it("rejects reordered wallet return values and broadcasts nothing", async () => {
    seed(); chunkSize = 2;
    mocks.signAll.mockImplementation(async (txs: VersionedTransaction[]) => txs.map(tx => { tx.sign([testKeypair(1)]); return tx; }).reverse());
    await render(); await act(async () => { await controller.cleanupAll(); });
    expect(broadcasts).toHaveLength(0); expect(controller.error).toMatch(/required instruction|blockhash|fee payer|required signer/);
  });
  it("prevents duplicate clicks from opening a second signing prompt", async () => {
    seed(); await render(); await act(async () => { await Promise.all([controller.cleanupAll(), controller.cleanupAll()]); }); await flush();
    expect(mocks.sign).toHaveBeenCalledOnce(); expect(broadcasts).toHaveLength(1);
  });
  it.each(["wallet", "other-tab"])("does not send signatures approved after %s changed", async change => {
    seed(); let resolve!: (tx: VersionedTransaction) => void, signed!: VersionedTransaction;
    mocks.sign.mockImplementation((tx: VersionedTransaction) => { signed = tx; return new Promise(done => { resolve = done; }); });
    await render(); let work!: Promise<void>; await act(async () => { work = controller.cleanupAll(); });
    if (change === "wallet") { wallet = testKeypair(90).publicKey.toBase58(); await render(); }
    else window.localStorage.setItem(compoundAttemptKey(fixture.wallet, fixture.attempt.positionMint), "other-tab-record");
    await act(async () => { signed.sign([testKeypair(1)]); resolve(signed); await work; });
    expect(broadcasts).toHaveLength(0); expect(window.localStorage.getItem(cleanupBatchKey(fixture.wallet))).toBeNull();
  });
});

let admission = true;
let batch: ReturnType<typeof useCleanupBatchController>;
function BatchAdmissionHarness() {
  const connection = useWalletConnection();
  const value = useCleanupBatchController({ wallet, identity: `${wallet}:${fixture.state.positionMint}`,
    connection, blocked: false, canStart: () => admission, onReceipts: () => {}, onConfirmed: () => {} });
  useLayoutEffect(() => { batch = value; });
  return null;
}

describe("live admission after durable batch persistence", () => {
  it.each(["persist", "first-broadcast"].flatMap(phase => [false, true].map(revoke => ({ phase, revoke }))))
  ("retains signed history after $phase, revoked=$revoke", async ({ phase, revoke }) => {
    admission = true; seed(); chunkSize = 2; result = "pending";
    await act(async () => root.render(createElement(BatchAdmissionHarness)));
    await flush();
    const storage = window.localStorage;
    let savedSnapshot: string | null = null;
    vi.stubGlobal("localStorage", new Proxy(storage, { get(target, property) {
      if (property === "setItem") return (key: string, value: string) => {
        target.setItem(key, value);
        if (key === cleanupBatchKey(fixture.wallet)) {
          savedSnapshot = value;
          if (phase === "persist" && revoke) admission = false;
        }
      };
      return Reflect.get(target, property);
    } }));
    let requests = 0;
    const handler = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) => {
      if (url === "/api/compound-cleanup-broadcast") {
        requests++;
        if (phase === "first-broadcast" && revoke) {
          admission = false;
          return Promise.reject(new Error("unknown transport outcome after revocation"));
        }
      }
      return handler(url, init);
    });
    let outcome: Awaited<ReturnType<typeof batch.start>> | undefined;
    const stages: string[] = [];
    await act(async () => { outcome = await batch.start([receipt(0), receipt(1), receipt(2)], { onStage: (stage) => stages.push(stage), confirm: { maxWaitMs: 0 } }); });
    expect(mocks.signAll).toHaveBeenCalledOnce();
    // Signed and saved is never signed again. The row is not done while confirmations are still pending (or failed).
    expect(outcome).toMatchObject({ status: "failed", outcomeUnconfirmed: true });
    expect(stages.slice(0, 2)).toEqual(["preparing", "wallet"]);
    expect(stages).toContain("confirming");
    expect(requests).toBe(revoke ? phase === "persist" ? 0 : 1 : 3);
    expect(savedSnapshot).not.toBeNull();
    expect(JSON.parse(savedSnapshot!).transactions).toHaveLength(3);
    expect(batch.unresolved).toBe(true);
    if (revoke) expect(batch.error).toContain("authorization changed");
    // A later click cannot sign over retained unknown signatures, even after admission is restored.
    admission = true;
    await act(async () => { outcome = await batch.start([receipt(0), receipt(1), receipt(2)]); });
    expect(mocks.signAll).toHaveBeenCalledOnce();
    expect(outcome).toMatchObject({ status: "refused" });
  });
});

describe("cleanup row is done only after on-chain settlement", () => {
  it("marks the cleanup done after every signed transaction confirms", async () => {
    admission = true; seed(); result = "success";
    await act(async () => root.render(createElement(BatchAdmissionHarness)));
    await flush();
    let outcome: Awaited<ReturnType<typeof batch.start>> | undefined;
    const stages: string[] = [];
    await act(async () => { outcome = await batch.start([receipt(0)], { onStage: (stage) => stages.push(stage) }); });
    expect(outcome?.status).toBe("done");
    expect(outcome && "signatures" in outcome ? outcome.signatures : []).toHaveLength(1);
    expect(stages).toEqual(["preparing", "wallet", "broadcasting", "confirming"]);
    expect(batch.unresolved).toBe(false);
  });
  it("fails the cleanup row (recovery) when a signed transaction fails on-chain, and does not sign again", async () => {
    admission = true; seed(); result = "failed";
    await act(async () => root.render(createElement(BatchAdmissionHarness)));
    await flush();
    let outcome: Awaited<ReturnType<typeof batch.start>> | undefined;
    await act(async () => { outcome = await batch.start([receipt(0)]); });
    // A landed failure now says so (it used to be the generic "The cleanup did not complete.").
    expect(outcome).toMatchObject({ status: "failed", reason: "chain-failed", error: CLEANUP_CHAIN_FAILED });
    expect(outcome).not.toHaveProperty("outcomeUnconfirmed");
    expect(mocks.sign).toHaveBeenCalledOnce();
    expect(JSON.parse(window.localStorage.getItem(cleanupBatchKey(fixture.wallet))!).transactions).toHaveLength(1);
    expect(batch.unresolved).toBe(false);
  });
});

describe("compound all shares this controller (SD-20)", () => {
  it("shows a compound another flow saved without a reload, admits the cleanup only once Solana settles it, then runs the batch", async () => {
    await render();
    expect(controller.receipts).toEqual([]);
    expect(controller.cleanupAdmission()).toBe(true);
    // Compound all saved a Raydium compound (its attempt and harvest receipt) without going through this controller.
    persistCompoundAttempt(localStorage, fixture.attempt);
    let status: "pending" | "success" = "pending";
    const handler = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) => url === "/api/compound-confirm"
      ? Promise.resolve(Response.json({ signature: fixture.attempt.signature, status, chainStatus: status, state: null }))
      : handler(url, init));
    await act(async () => { controller.reloadSaved(); });
    await flush();
    expect(controller.attempt?.signature).toBe(fixture.attempt.signature);
    expect(controller.receipts.map((item) => item.sourceSignature)).toEqual([fixture.attempt.signature]);
    expect(controller.cleanupAdmission()).toBe(false);
    status = "success";
    await act(async () => { await vi.advanceTimersByTimeAsync(4_100); });
    expect(controller.cleanupAdmission()).toBe(true);
    let outcome: Awaited<ReturnType<typeof controller.startCleanupBatch>> | undefined;
    await act(async () => { outcome = await controller.startCleanupBatch(controller.receipts); });
    expect(outcome).toMatchObject({ status: "done" });
    expect(broadcasts).toHaveLength(1);
  });
});

describe("a cleanup that is signed but never lands on Solana (LJ 11/28)", () => {
  const sleep = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };
  async function startWith(confirmAnswers: (poll: number, body: { signature: string }) => Response | Promise<Response>, broadcastAnswer?: () => Response | Promise<Response>) {
    admission = true; seed(1);
    await act(async () => root.render(createElement(BatchAdmissionHarness)));
    await flush();
    const handler = fetchMock.getMockImplementation()!;
    let polls = 0;
    fetchMock.mockImplementation((url, init) => {
      if (url === "/api/compound-cleanup-confirm") return Promise.resolve(confirmAnswers(++polls, JSON.parse(String(init.body))));
      if (url === "/api/compound-cleanup-broadcast" && broadcastAnswer) return Promise.resolve(broadcastAnswer());
      return handler(url, init);
    });
    let outcome: Awaited<ReturnType<typeof batch.start>> | undefined;
    await act(async () => { outcome = await batch.start([receipt(0)], { confirm: { intervalMs: 4_000, maxWaitMs: 170_000, sleep } }); });
    return { outcome: outcome!, polls: () => polls };
  }
  const notSeen = (body: { signature: string }) => Response.json({ signature: body.signature, status: "pending", chainStatus: "pending", onChain: false });
  const expired = (body: { signature: string }) => Response.json({ signature: body.signature, status: "expired", chainStatus: "expired", onChain: false });

  it("sends the same signed bytes again while Solana has not seen them, never asks the wallet twice, then names the expiry", async () => {
    const { outcome } = await startWith((poll, body) => poll < 6 ? notSeen(body) : expired(body));
    expect(outcome).toMatchObject({ status: "failed", reason: "expired-unlanded", error: CLEANUP_EXPIRED });
    expect(outcome).not.toHaveProperty("outcomeUnconfirmed");
    expect(mocks.sign).toHaveBeenCalledOnce();
    // The first send plus a re-send every 6 seconds (polls at 8s and 16s), always the same signature.
    expect(broadcasts.length).toBe(3);
    expect(new Set(broadcasts).size).toBe(1);
    expect(JSON.parse(window.localStorage.getItem(cleanupBatchKey(fixture.wallet))!).transactions[0].status).toBe("expired");
    expect(mocks.capture).toHaveBeenCalledOnce();
    expect(mocks.capture).toHaveBeenCalledWith("expired-unlanded", expect.objectContaining({ stage: "confirming", transactions: 1, rebroadcasts: 2,
      blockhashToSignMs: expect.any(Number), signToBroadcastMs: expect.any(Number), broadcastToConfirmMs: expect.any(Number) }));
    expect(CLEANUP_EXPIRED).toContain("still in the harvest account");
    expect(CLEANUP_EXPIRED).toContain("Retry the cleanup");
    expect(JSON.stringify(mocks.capture.mock.calls)).not.toContain(fixture.wallet);
  });
  it("refreshes the blockhash after prepare and before the wallet signs, and marks later sends as rebroadcasts", async () => {
    admission = true; seed(1);
    await act(async () => root.render(createElement(BatchAdmissionHarness)));
    await flush();
    const order: string[] = [];
    const handler = fetchMock.getMockImplementation()!;
    let polls = 0;
    fetchMock.mockImplementation((url, init) => {
      order.push(String(url));
      if (url === "/api/compound-cleanup-broadcast") {
        const body = JSON.parse(String(init.body));
        if (broadcasts.length) {
          expect(body.rebroadcast).toBe(true);
          expect(body.rebroadcastPermit).toBe(`rp-${broadcasts[0]}`);
        } else {
          expect(body.rebroadcast).toBeUndefined();
          expect(body.rebroadcastPermit).toBeUndefined();
        }
      }
      if (url === "/api/compound-cleanup-confirm") {
        const body = JSON.parse(String(init.body));
        return Promise.resolve(++polls < 6 ? notSeen(body) : expired(body));
      }
      return handler(url, init);
    });
    mocks.sign.mockImplementation(async (tx: VersionedTransaction) => { order.push("sign"); tx.sign([testKeypair(1)]); return tx; });
    let outcome: Awaited<ReturnType<typeof batch.start>> | undefined;
    await act(async () => { outcome = await batch.start([receipt(0)], { confirm: { intervalMs: 4_000, maxWaitMs: 170_000, sleep } }); });
    expect(outcome).toMatchObject({ status: "failed", reason: "expired-unlanded" });
    expect(order.indexOf("/api/compound-cleanup-prepare")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("/api/compound-cleanup-refresh")).toBeGreaterThan(order.indexOf("/api/compound-cleanup-prepare"));
    expect(order.indexOf("sign")).toBeGreaterThan(order.indexOf("/api/compound-cleanup-refresh"));
    expect(broadcasts.length).toBeGreaterThan(1);
  });
  it("does not send again once Solana has seen the transaction", async () => {
    const { outcome } = await startWith((poll, body) => poll < 3 ? notSeen(body)
      : poll < 8 ? Response.json({ signature: body.signature, status: "pending", chainStatus: "pending", onChain: true })
      : Response.json({ signature: body.signature, status: "success", chainStatus: "success", onChain: true }));
    expect(outcome.status).toBe("done");
    expect(broadcasts.length).toBe(1);
    expect(mocks.capture).not.toHaveBeenCalled();
  });
  it("shows the server's refusal when it sent nothing, instead of the generic text", async () => {
    const { outcome, polls } = await startWith((_poll, body) => notSeen(body),
      () => Response.json({ error: "Cleanup transaction simulation failed", sent: false }, { status: 400 }));
    expect(outcome).toMatchObject({ status: "failed", reason: "rejected-before-send" });
    expect((outcome as { error: string }).error).toContain("Cleanup transaction simulation failed");
    expect(polls()).toBe(0);
    expect(mocks.sign).toHaveBeenCalledOnce();
    expect(mocks.capture).toHaveBeenCalledWith("rejected-before-send", expect.objectContaining({ detail: expect.stringContaining("simulation failed") }));
  });
  it("records a send that errored with an unknown outcome and keeps polling the original signature", async () => {
    const { outcome } = await startWith((poll, body) => poll < 3 ? notSeen(body) : expired(body), () => { throw new TypeError("Failed to fetch"); });
    expect(outcome).toMatchObject({ status: "failed", reason: "expired-unlanded", detail: expect.stringContaining("Failed to fetch") });
    expect(mocks.sign).toHaveBeenCalledOnce();
  });
  it("reports a landed failure with its own message", async () => {
    const { outcome } = await startWith((_poll, body) => Response.json({ signature: body.signature, status: "failed", chainStatus: "failed", onChain: true }));
    expect(outcome).toMatchObject({ reason: "chain-failed", error: CLEANUP_CHAIN_FAILED });
    expect(mocks.capture).toHaveBeenCalledWith("chain-failed", expect.any(Object));
  });
  it("does not report a wallet decline to Sentry", async () => {
    admission = true; seed(1);
    await act(async () => root.render(createElement(BatchAdmissionHarness)));
    await flush();
    mocks.sign.mockRejectedValue(new Error("User rejected the request."));
    let outcome: Awaited<ReturnType<typeof batch.start>> | undefined;
    await act(async () => { outcome = await batch.start([receipt(0)]); });
    expect(outcome).toMatchObject({ status: "failed", reason: "stopped", error: "User rejected the request." });
    expect(mocks.capture).not.toHaveBeenCalled();
  });
});

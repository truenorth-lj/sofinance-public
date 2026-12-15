import { VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import type { ReclaimItem } from "./model";
import { runReclaim, type ReclaimRunDeps } from "./run-client";
import type { ReclaimConfirmation, ReclaimPrepared, ReclaimSummary } from "./types";

const WALLET = "Wallet11111111111111111111111111111111111111";
const item = (id: string, rent = 2_000_000) => ({ id, rentLamports: rent }) as ReclaimItem;
const summary = (...items: ReclaimItem[]): ReclaimSummary => ({ operation: "reclaim", wallet: WALLET, items, feeLamports: 5000, sizeBytes: 800, blockhash: "B", lastValidBlockHeight: 1, expiresAt: 1 });
const prepared = (...groups: ReclaimItem[][]): ReclaimPrepared => ({ wallet: WALLET, gone: [], failed: [],
  transactions: groups.map((group, index) => ({ summary: summary(...group), permit: "permit" + index, unsignedTransaction: "unsigned" + index })) });
const tx = (name: string) => name as unknown as VersionedTransaction;

function deps(patch: Partial<ReclaimRunDeps> & { plan: ReclaimPrepared; statuses?: Record<string, ReclaimConfirmation["status"][]> }): ReclaimRunDeps & { signed: string[]; sent: string[] } {
  const signed: string[] = [], sent: string[] = [];
  const statuses = patch.statuses ?? {};
  return { signed, sent, prepare: async () => patch.plan, decode: (value) => tx(value), encode: (value) => "signed-" + (value as unknown as string), signatureOf: (value) => "sig-" + (value as unknown as string),
    sign: async (value) => { signed.push(value as unknown as string); return value; },
    broadcast: async ({ signedTransaction }) => { sent.push(signedTransaction); return "sig-" + signedTransaction.replace("signed-", ""); },
    confirm: async (_wallet, _summary, signature) => ({ signature, status: statuses[signature]?.shift() ?? "success" }),
    sleep: async () => {}, ...patch };
}

describe("runReclaim", () => {
  it("signs, sends and confirms each transaction in order, and counts the rent that came back", async () => {
    const d = deps({ plan: prepared([item("a"), item("b")], [item("c", 3_000_000)]) });
    const progress: string[] = [];
    const result = await runReclaim(d, WALLET, ["a", "b", "c"], (step) => progress.push(step.stage === "preparing" ? "preparing" : step.stage + step.index));
    expect(result).toEqual({ closedIds: ["a", "b", "c"], reclaimedLamports: 7_000_000, failedIds: [], signatures: ["sig-unsigned0", "sig-unsigned1"], problem: null });
    expect(d.signed).toEqual(["unsigned0", "unsigned1"]);
    expect(progress).toEqual(["preparing", "signing1", "signing2", "confirming1", "confirming2"]);
  });

  it("stops at a cancelled approval and keeps what was already sent", async () => {
    const d = deps({ plan: prepared([item("a")], [item("b")]) });
    let calls = 0;
    d.sign = async (value) => { if (++calls === 2) throw Object.assign(new Error("User rejected the request"), { code: 4001 }); return value; };
    const result = await runReclaim(d, WALLET, ["a", "b"], () => {});
    expect(result.problem).toBe("rejected");
    expect(result.closedIds).toEqual(["a"]);
    expect(result.failedIds).toEqual(["b"]);
    expect(d.sent).toHaveLength(1);
  });

  it("looks up the signature after a broadcast error instead of resending", async () => {
    const d = deps({ plan: prepared([item("a")]) });
    d.broadcast = vi.fn(async () => { throw new Error("timeout"); });
    const result = await runReclaim(d, WALLET, ["a"], () => {});
    expect(d.broadcast).toHaveBeenCalledTimes(1);
    expect(result.closedIds).toEqual(["a"]);
    expect(result.problem).toBeNull();
  });

  it("reports a send that never landed as expired, and one that is still unknown as needing a check", async () => {
    const expired = deps({ plan: prepared([item("a")]), statuses: { "sig-unsigned0": ["expired"] } });
    expect((await runReclaim(expired, WALLET, ["a"], () => {})).problem).toBe("expired");
    const unknown = deps({ plan: prepared([item("a")]), statuses: { "sig-unsigned0": ["manual-review"] } });
    expect((await runReclaim(unknown, WALLET, ["a"], () => {})).problem).toBe("manual-review");
    const failed = deps({ plan: prepared([item("a")]), statuses: { "sig-unsigned0": ["failed"] } });
    const outcome = await runReclaim(failed, WALLET, ["a"], () => {});
    expect(outcome.problem).toBe("failed");
    expect(outcome.reclaimedLamports).toBe(0);
  });

  it("waits through pending checks", async () => {
    const d = deps({ plan: prepared([item("a")]), statuses: { "sig-unsigned0": ["pending", "pending", "success"] } });
    expect((await runReclaim(d, WALLET, ["a"], () => {})).closedIds).toEqual(["a"]);
  });

  it("flags accounts the server could not build as stale", async () => {
    const plan = prepared([item("a")]);
    plan.failed = ["z"]; plan.gone = ["y"];
    const result = await runReclaim(deps({ plan }), WALLET, ["a", "y", "z"], () => {});
    expect(result.problem).toBe("stale");
    expect(result.failedIds).toEqual(["z"]);
    expect(result.closedIds).toEqual(["a"]);
  });
});

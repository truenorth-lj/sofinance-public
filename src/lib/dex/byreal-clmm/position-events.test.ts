import { describe, expect, it } from "vitest";
import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { aggregateCashflowsForPosition } from "@/lib/position-performance-events";
import fixture from "./fixtures/position-history.json";
import { parseByrealPositionCashflowEvents } from "./position-events";

/**
 * Three real mainnet receipts of one SPCX position (public chain data, trimmed to logs and instruction accounts): its open, a
 * claim (a zero-liquidity decrease) and an add. The amounts below are what the program's own events recorded.
 */
const context = { positionMint: fixture.positionMint, positionAccount: fixture.positionAccount, poolId: fixture.poolId, mintA: "a", mintB: "b", vaultA: "va", vaultB: "vb" };
const asTx = (raw: (typeof fixture.txs)[number], over: { logs?: string[]; instructions?: { programId: string; accounts: string[] }[] } = {}): ParsedTransactionWithMeta => {
  const ix = (item: { programId: string; accounts: string[] }) => ({ programId: new PublicKey(item.programId), accounts: item.accounts.map((a) => new PublicKey(a)), data: "" });
  return {
    slot: 1, blockTime: raw.blockTime, version: 0,
    transaction: { signatures: [raw.signature], message: { accountKeys: [], instructions: (over.instructions ?? raw.instructions).map(ix) } },
    meta: { err: null, logMessages: over.logs ?? raw.logs, innerInstructions: raw.inner.map((group) => ({ index: group.index, instructions: group.instructions.map(ix) })) },
  } as unknown as ParsedTransactionWithMeta;
};
const [open, claim, add] = fixture.txs;

describe("parseByrealPositionCashflowEvents (live SPCX receipts)", () => {
  it("reads the open: range and the first deposit", () => {
    expect(parseByrealPositionCashflowEvents(open!.logs, asTx(open!), context)).toEqual([
      expect.objectContaining({ kind: "open", poolState: fixture.poolId, tickLower: 46_045, tickUpper: 46_063, liquidity: "36848401584", amountA: "2642712", amountB: "67299601" }),
    ]);
  });
  it("a claim is a decrease of zero liquidity that carries only fees", () => {
    expect(parseByrealPositionCashflowEvents(claim!.logs, asTx(claim!), context)).toEqual([
      { kind: "decrease", positionNftMint: fixture.positionMint, liquidity: "0", principalA: "0", principalB: "0", feeA: "9", feeB: "1195" },
    ]);
  });
  it("reads an add", () => {
    expect(parseByrealPositionCashflowEvents(add!.logs, asTx(add!), context)).toEqual([
      { kind: "increase", positionNftMint: fixture.positionMint, liquidity: "602620424", amountA: "25301", amountB: "2891999" },
    ]);
  });
  it("aggregates a history into deposits and collected fees", () => {
    const events = [open!, claim!, add!].flatMap((tx) => parseByrealPositionCashflowEvents(tx.logs, asTx(tx), context));
    const totals = aggregateCashflowsForPosition(events, fixture.positionMint, fixture.poolId);
    expect(totals).toMatchObject({ depositedA: 2_642_712n + 25_301n, depositedB: 67_299_601n + 2_891_999n, feesCollectedA: 9n, feesCollectedB: 1_195n, openCount: 1, increaseCount: 1, decreaseCount: 1 });
  });
  it("refuses truncated logs instead of reading a prefix of the events", () => {
    expect(() => parseByrealPositionCashflowEvents([...claim!.logs, "Log truncated"], asTx(claim!), context)).toThrow(/incomplete/);
  });
  it("ignores event lines when no Byreal instruction names the position", () => {
    const foreign = claim!.instructions.map((ix) => ix.programId === BYREAL_CLMM_PROGRAM_ID ? { ...ix, programId: "11111111111111111111111111111111" } : ix);
    const stripped = { ...claim!, inner: [] };
    expect(parseByrealPositionCashflowEvents(claim!.logs, asTx(stripped, { instructions: foreign }), context)).toEqual([]);
  });
  it("a failed transaction yields nothing", () => {
    const failed = asTx(claim!);
    (failed.meta as { err: unknown }).err = { InstructionError: [0, "Custom"] };
    expect(parseByrealPositionCashflowEvents(claim!.logs, failed, context)).toEqual([]);
  });
});

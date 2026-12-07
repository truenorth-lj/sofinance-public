import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VENUE_PROGRAM_IDS } from "@/lib/dex/venue-programs";
import { findBurnedPositionCloses, noteBackfillAttempts, backfillCandidates, resetClosedPositionBackfill } from "./backfill-closed-positions";

const mint = "Mint111111111111111111111111111111111111111";
const account = "Acct111111111111111111111111111111111111111";
const programId = VENUE_PROGRAM_IDS["raydium-clmm"];
const closeData = createHash("sha256").update("global:close_position").digest().subarray(0, 8);

function closeTx(blockTime = 1_700_000_000) {
  return {
    blockTime,
    meta: { err: null, innerInstructions: [] },
    transaction: { message: {
      staticAccountKeys: ["Signer11111111111111111111111111111111111111", mint, account, programId],
      header: { numRequiredSignatures: 1 },
      compiledInstructions: [{ programIdIndex: 3, accountKeyIndexes: [0, 1, 2], data: closeData }],
    } },
  };
}

function chain(overrides: Partial<{
  accounts: (object | null)[];
  signatures: { signature: string; err: unknown }[];
  transaction: unknown;
}> = {}) {
  const getTransaction = vi.fn(async () => overrides.transaction === undefined ? closeTx() : overrides.transaction);
  return {
    getMultipleAccountsInfo: vi.fn(async () => overrides.accounts ?? [null]),
    getSignaturesForAddress: vi.fn(async () => overrides.signatures ?? [{ signature: "sig", err: null }]),
    getTransaction,
  };
}

beforeEach(() => { resetClosedPositionBackfill(); });

describe("findBurnedPositionCloses", () => {
  it("sets the close time from the parser's close transaction when the account is gone", async () => {
    const found = await findBurnedPositionCloses([{ positionMint: mint, positionAccount: account }], chain());
    expect(found).toEqual([{ positionMint: mint, closedAt: new Date(1_700_000_000 * 1000) }]);
  });

  it("leaves a position alone when its account still exists", async () => {
    const rpc = chain({ accounts: [{}] });
    expect(await findBurnedPositionCloses([{ positionMint: mint, positionAccount: account }], rpc)).toEqual([]);
    expect(rpc.getSignaturesForAddress).not.toHaveBeenCalled();
  });

  it("does not mark a gone account closed when the scanned transactions are not a close", async () => {
    const rpc = chain({ transaction: { ...closeTx(), transaction: { message: {
      staticAccountKeys: ["Signer11111111111111111111111111111111111111", mint, account, programId],
      header: { numRequiredSignatures: 1 },
      compiledInstructions: [{ programIdIndex: 3, accountKeyIndexes: [0], data: Buffer.alloc(8) }],
    } } } });
    expect(await findBurnedPositionCloses([{ positionMint: mint, positionAccount: account }], rpc)).toEqual([]);
  });

  it("does not rescan a mint that was just checked", () => {
    noteBackfillAttempts([mint]);
    expect(backfillCandidates([{ positionMint: mint }, { positionMint: "other" }])).toEqual([{ positionMint: "other" }]);
  });
});

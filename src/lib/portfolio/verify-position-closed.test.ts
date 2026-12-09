import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { VENUE_PROGRAM_IDS, observeTransaction } from "@/lib/dex/venue-programs";
import { assessPositionClose } from "./verify-position-closed";

const wallet = PublicKey.unique();
const other = PublicKey.unique();
const mint = PublicKey.unique();
const account = PublicKey.unique();
const program = new PublicKey(VENUE_PROGRAM_IDS["raydium-clmm"]);
const WALLET = wallet.toBase58();
const MINT = mint.toBase58();
const ACCOUNT = account.toBase58();
const PROGRAM = program.toBase58();
const BLOCK_TIME = 1_600_000_000;
const disc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);

function observed(data: Buffer, signer: PublicKey = wallet, programId: PublicKey = program) {
  return observeTransaction({
    blockTime: BLOCK_TIME,
    meta: { err: null, innerInstructions: [] },
    transaction: { message: {
      staticAccountKeys: [signer, mint, account, programId].map((key) => key.toBase58()),
      header: { numRequiredSignatures: 1 },
      compiledInstructions: [{ programIdIndex: 3, accountKeyIndexes: [0, 1, 2], data }],
    } },
  });
}

function openPosition(liquidity: bigint) {
  const data = Buffer.alloc(281);
  Buffer.from("466f967ee60f1975", "hex").copy(data);
  data.writeBigUInt64LE(liquidity, 81);
  return { owner: PROGRAM, data };
}

const base = {
  wallet: WALLET, positionMint: MINT, positionAccount: ACCOUNT, programId: PROGRAM, account: null,
};

describe("assessPositionClose", () => {
  it("rejects a missing or failed signature", () => {
    expect(assessPositionClose({ ...base, transaction: null }).ok).toBe(false);
    expect(assessPositionClose({ ...base, transaction: observeTransaction({
      blockTime: BLOCK_TIME, meta: { err: { InstructionError: [0, "Custom"] } },
      transaction: { message: { header: { numRequiredSignatures: 1 }, staticAccountKeys: [WALLET] } },
    }) })).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a transaction signed by someone else", () => {
    expect(assessPositionClose({ ...base, transaction: observed(disc("close_position"), other) })).toEqual({ ok: false, reason: "wrong_signer" });
  });

  it("rejects a transaction that does not call this venue program on the position", () => {
    expect(assessPositionClose({ ...base, transaction: observed(disc("close_position"), wallet, other) })).toEqual({ ok: false, reason: "wrong_program" });
  });

  it("rejects a touch-only instruction, a junk instruction, and a replayed open or add", () => {
    expect(assessPositionClose({ ...base, transaction: observed(disc("increase_liquidity")) })).toEqual({ ok: false, reason: "wrong_program" });
    expect(assessPositionClose({ ...base, transaction: observed(Buffer.alloc(8)) })).toEqual({ ok: false, reason: "wrong_program" });
    expect(assessPositionClose({ ...base, transaction: observed(disc("open_position")) })).toEqual({ ok: false, reason: "wrong_program" });
    expect(assessPositionClose({ ...base, transaction: observed(disc("open_position_v2")) })).toEqual({ ok: false, reason: "wrong_program" });
  });

  it("rejects a co-signer who is not the close authority", () => {
    const transaction = observeTransaction({
      blockTime: BLOCK_TIME,
      meta: { err: null, innerInstructions: [] },
      transaction: { message: {
        staticAccountKeys: [wallet, other, mint, account, program].map((key) => key.toBase58()),
        header: { numRequiredSignatures: 2 },
        compiledInstructions: [{ programIdIndex: 4, accountKeyIndexes: [1, 2, 3], data: disc("close_position") }],
      } },
    });
    expect(assessPositionClose({ ...base, transaction })).toEqual({ ok: false, reason: "wrong_signer" });
  });

  it("rejects a position account that still exists, including zero liquidity", () => {
    const transaction = observed(disc("close_position"));
    expect(assessPositionClose({ ...base, transaction, account: openPosition(5n) })).toEqual({ ok: false, reason: "position_still_open" });
    expect(assessPositionClose({ ...base, transaction, account: openPosition(0n) })).toEqual({ ok: false, reason: "position_still_open" });
  });

  it("accepts a burned account closed by its owner and uses the block time", () => {
    expect(assessPositionClose({ ...base, transaction: observed(disc("close_position")) })).toEqual({
      ok: true, closedAt: new Date(BLOCK_TIME * 1000),
    });
  });
});

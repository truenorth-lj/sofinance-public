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

function confirmed(signer: PublicKey = wallet, programId: PublicKey = program) {
  return observeTransaction({
    blockTime: BLOCK_TIME,
    meta: { err: null, innerInstructions: [] },
    transaction: { message: {
      staticAccountKeys: [signer, mint, account, programId].map((key) => key.toBase58()),
      header: { numRequiredSignatures: 1 },
      compiledInstructions: [{ programIdIndex: 3, accountKeyIndexes: [0, 2, 1], data: Buffer.alloc(8) }],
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
    expect(assessPositionClose({ ...base, transaction: confirmed(other) })).toEqual({ ok: false, reason: "wrong_signer" });
  });

  it("rejects a transaction that does not call this venue program on the position", () => {
    expect(assessPositionClose({ ...base, transaction: confirmed(wallet, other) })).toEqual({ ok: false, reason: "wrong_program" });
  });

  it("rejects a position that still holds liquidity", () => {
    expect(assessPositionClose({ ...base, transaction: confirmed(), account: openPosition(5n) })).toEqual({
      ok: false, reason: "position_still_open",
    });
  });

  it("accepts a gone account or zero liquidity and uses the block time", () => {
    const closedAt = new Date(BLOCK_TIME * 1000);
    expect(assessPositionClose({ ...base, transaction: confirmed() })).toEqual({ ok: true, closedAt });
    expect(assessPositionClose({ ...base, transaction: confirmed(), account: openPosition(0n) })).toEqual({ ok: true, closedAt });
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PersonalPositionLayout } from "@raydium-io/raydium-sdk-v2";
import { RAYDIUM_CLMM_PROGRAM_ID } from "@sofinance/engine/ids";
import { BYREAL_CLMM_PROGRAM_ID, BYREAL_PERSONAL_POSITION_LEN, BYREAL_POSITION_DISCRIMINATOR } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPersonalPosition } from "@sofinance/engine/protocols/byreal/layout";
import { METEORA_DLMM_PROGRAM_ID } from "@sofinance/engine/protocols/meteora/constants";
import { METEORA_POSITION_V2_DISCRIMINATOR, decodeMeteoraPosition } from "@sofinance/engine/protocols/meteora/position";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "@sofinance/engine/protocols/orca/constants";
import { ORCA_POSITION_ACCOUNT_LEN, ORCA_POSITION_DISCRIMINATOR, decodeOrcaPosition } from "@sofinance/engine/protocols/orca/position";
import { VENUE_PROGRAM_IDS, observeTransaction, positionAccountLiquidity, programIdForVenue, transactionCloseAuthority, transactionClosesPosition } from "./venue-programs";

const anchor = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);

describe("venue programs", () => {
  it("matches the program id each registry venue builds with", () => {
    expect(VENUE_PROGRAM_IDS["raydium-clmm"]).toBe(RAYDIUM_CLMM_PROGRAM_ID.toBase58());
    expect(VENUE_PROGRAM_IDS["meteora-dlmm"]).toBe(METEORA_DLMM_PROGRAM_ID);
    expect(VENUE_PROGRAM_IDS["orca-whirlpool"]).toBe(ORCA_WHIRLPOOL_PROGRAM_ID);
    expect(VENUE_PROGRAM_IDS["byreal-clmm"]).toBe(BYREAL_CLMM_PROGRAM_ID);
    expect(programIdForVenue("uniswap-v4-rhc")).toBeNull();
  });

  it("is the check the position history migration enforces", () => {
    const sql = readFileSync("drizzle/0008_short_the_spike.sql", "utf8");
    for (const [venue, programId] of Object.entries(VENUE_PROGRAM_IDS)) {
      expect(sql).toContain(venue);
      expect(sql).toContain(programId);
    }
  });

  it("sees a close instruction and an NFT burn for the position mint", () => {
    const mint = "1".repeat(32);
    const close = transactionClosesPosition({
      transaction: { message: { instructions: [{
        programId: VENUE_PROGRAM_IDS["raydium-clmm"],
        data: Buffer.from(anchor("close_position")),
        accounts: ["owner", mint],
      }] } },
    }, mint);
    const burn = transactionClosesPosition({
      transaction: { message: { instructions: [{
        programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
        data: Buffer.from([8]),
        accounts: ["token-account", mint, "owner"],
      }] } },
    }, mint);
    const other = transactionClosesPosition({
      transaction: { message: { instructions: [{
        programId: VENUE_PROGRAM_IDS["orca-whirlpool"],
        data: Buffer.from(anchor("close_position_with_token_extensions")),
        accounts: ["owner", "2".repeat(32)],
      }] } },
    }, mint);
    expect(close).toBe(true);
    expect(burn).toBe(true);
    expect(other).toBe(false);
    expect(transactionCloseAuthority({
      transaction: { message: { instructions: [{
        programId: VENUE_PROGRAM_IDS["raydium-clmm"],
        data: Buffer.from(anchor("close_position")),
        accounts: ["owner", mint],
      }] } },
    }, mint)).toBe("owner");
    expect(transactionCloseAuthority({
      transaction: { message: { instructions: [{
        programId: VENUE_PROGRAM_IDS["meteora-dlmm"],
        data: Buffer.from(anchor("close_position2")),
        accounts: [mint, "sender"],
      }] } },
    }, mint)).toBe("sender");
    expect(transactionCloseAuthority({
      transaction: { message: { instructions: [{
        programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        data: Buffer.from([8]),
        accounts: ["token-account", mint, "burner"],
      }] } },
    }, mint)).toBe("burner");
  });

  it("accepts a real close and rejects a victim mint appended after the attacker's close", () => {
    const own = "OwnMint1111111111111111111111111111111111";
    const victim = "VictimMint1111111111111111111111111111111";
    const stranger = "StrangerProgram11111111111111111111111111";
    const cases = [
      {
        programId: VENUE_PROGRAM_IDS["raydium-clmm"],
        name: "close_position",
        accounts: ["owner", own, "nft-account", "personal-position", "system", "token-program"],
        authority: "owner",
      },
      {
        programId: VENUE_PROGRAM_IDS["byreal-clmm"],
        name: "close_position",
        accounts: ["owner", own, "nft-account", "personal-position", "system", "token-program"],
        authority: "owner",
      },
      {
        programId: VENUE_PROGRAM_IDS["orca-whirlpool"],
        name: "close_position_with_token_extensions",
        accounts: ["authority", "receiver", "position", own, "token-account", "token-2022"],
        authority: "authority",
      },
      {
        programId: VENUE_PROGRAM_IDS["orca-whirlpool"],
        name: "close_position",
        accounts: ["authority", "receiver", "position", own, "token-account", "token-program"],
        authority: "authority",
      },
      {
        programId: VENUE_PROGRAM_IDS["meteora-dlmm"],
        name: "close_position2",
        accounts: [own, "sender", "rent-receiver", "event-authority", "program"],
        authority: "sender",
      },
      {
        programId: VENUE_PROGRAM_IDS["meteora-dlmm"],
        name: "close_position",
        accounts: [own, "lb-pair", "bin-lower", "bin-upper", "sender", "rent-receiver", "event-authority", "program"],
        authority: "sender",
      },
    ];
    for (const item of cases) {
      const real = { transaction: { message: { instructions: [{
        programId: item.programId, data: Buffer.from(anchor(item.name)), accounts: item.accounts,
      }] } } };
      const attacked = { transaction: { message: { instructions: [{
        programId: item.programId, data: Buffer.from(anchor(item.name)), accounts: [...item.accounts, victim],
      }] } } };
      const wrongProgram = { transaction: { message: { instructions: [{
        programId: stranger, data: Buffer.from(anchor(item.name)), accounts: item.accounts,
      }] } } };
      expect(transactionClosesPosition(real, own), item.name).toBe(true);
      expect(transactionCloseAuthority(real, own), item.name).toBe(item.authority);
      expect(transactionClosesPosition(attacked, own), item.name).toBe(true);
      expect(transactionClosesPosition(attacked, victim), item.name).toBe(false);
      expect(transactionCloseAuthority(attacked, victim), item.name).toBeNull();
      expect(transactionClosesPosition(wrongProgram, own), item.name).toBe(false);
    }
  });

  it("reads liquidity from the same bytes each venue decoder uses", () => {
    expect(PersonalPositionLayout.offsetOf("liquidity")).toBe(81);
    expect(PersonalPositionLayout.span).toBe(281);
    const raydium = Buffer.alloc(PersonalPositionLayout.span);
    Buffer.from("466f967ee60f1975", "hex").copy(raydium);
    raydium.writeBigUInt64LE(42n, PersonalPositionLayout.offsetOf("liquidity"));
    expect(positionAccountLiquidity(VENUE_PROGRAM_IDS["raydium-clmm"], raydium)).toBe(42n);
    expect(positionAccountLiquidity(VENUE_PROGRAM_IDS["raydium-clmm"], Buffer.alloc(8))).toBeNull();

    const byreal = Buffer.alloc(BYREAL_PERSONAL_POSITION_LEN);
    Buffer.from(BYREAL_POSITION_DISCRIMINATOR).copy(byreal);
    byreal.writeBigUInt64LE(7n, 81);
    expect(positionAccountLiquidity(VENUE_PROGRAM_IDS["byreal-clmm"], byreal)).toBe(decodeByrealPersonalPosition(byreal).liquidity);

    const orca = Buffer.alloc(ORCA_POSITION_ACCOUNT_LEN);
    Buffer.from(ORCA_POSITION_DISCRIMINATOR, "hex").copy(orca);
    orca.writeBigUInt64LE(9n, 72);
    expect(positionAccountLiquidity(VENUE_PROGRAM_IDS["orca-whirlpool"], orca)).toBe(decodeOrcaPosition(orca).liquidity);

    const meteora = Buffer.alloc(8120);
    Buffer.from(METEORA_POSITION_V2_DISCRIMINATOR, "hex").copy(meteora);
    meteora.writeBigUInt64LE(11n, 72);
    const decoded = decodeMeteoraPosition(meteora);
    const shares = decoded.bins.reduce((sum, bin) => sum + bin.liquidityShare, 0n);
    expect(positionAccountLiquidity(VENUE_PROGRAM_IDS["meteora-dlmm"], meteora)).toBe(shares);
    expect(shares).toBe(11n);
  });

  it("reads a confirmed close, including its block time", () => {
    const mint = "Mint111111111111111111111111111111111111111";
    const programId = VENUE_PROGRAM_IDS["raydium-clmm"];
    const observed = observeTransaction({
      blockTime: 1_700_000_000,
      meta: { err: null, innerInstructions: [] },
      transaction: { message: {
        staticAccountKeys: ["Signer11111111111111111111111111111111111111", mint, programId],
        header: { numRequiredSignatures: 1 },
        compiledInstructions: [{ programIdIndex: 2, accountKeyIndexes: [0, 1], data: anchor("close_position") }],
      } },
    });
    expect(observed?.blockTime).toBe(1_700_000_000);
    expect(observed?.signers).toEqual(["Signer11111111111111111111111111111111111111"]);
    expect(observed?.closesPosition(mint)).toBe(true);
    expect(observed?.closeAuthority(mint)).toBe("Signer11111111111111111111111111111111111111");
    expect(observeTransaction({ blockTime: 1, meta: { err: { InstructionError: [0, ""] } }, transaction: { message: { header: { numRequiredSignatures: 1 }, staticAccountKeys: ["a"] } } })).toBeNull();
  });
});

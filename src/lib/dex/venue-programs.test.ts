import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RAYDIUM_CLMM_PROGRAM_ID } from "@sofinance/engine/ids";
import { BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { METEORA_DLMM_PROGRAM_ID } from "@sofinance/engine/protocols/meteora/constants";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "@sofinance/engine/protocols/orca/constants";
import { VENUE_PROGRAM_IDS, programIdForVenue, transactionClosesPosition } from "./venue-programs";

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
  });
});

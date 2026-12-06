import { describe, expect, it } from "vitest";
import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";
import { maxAssociatedTokenAccountSpace } from "@sofinance/engine/token-account-rent";
import {
  ADD_DEFAULT_ALLOWANCE_LAMPORTS, ADD_SIGNATURE_LAMPORTS, ADD_TEMP_ACCOUNT_RENT_LAMPORTS,
  ADD_TEMP_ACCOUNT_RENT_SAFETY_MARGIN_LAMPORTS, CLASSIC_165_BYTE_ATA_RENT_LAMPORTS,
  addAccountRentLamports, addAccountRentLamportsFromConnection, addMaxAllowanceLamports,
  addSolNeed, maxNativeSolAddLamports, missingPoolAtaRentLamports,
} from "./add-sol-budget";

const RESERVE = BigInt(MIN_SOL_LAMPORTS);
const NEED = ADD_DEFAULT_ALLOWANCE_LAMPORTS + ADD_SIGNATURE_LAMPORTS + RESERVE;
const POOL_A = "mintA";
const POOL_B = "mintB";

describe("shared Add SOL budget", () => {
  it("the default ATA rent is the classic 165-byte exemption plus a safety margin, not a 195-byte figure", () => {
    expect(CLASSIC_165_BYTE_ATA_RENT_LAMPORTS).toBe(2_039_280n);
    expect(ADD_TEMP_ACCOUNT_RENT_LAMPORTS).toBe(CLASSIC_165_BYTE_ATA_RENT_LAMPORTS + ADD_TEMP_ACCOUNT_RENT_SAFETY_MARGIN_LAMPORTS);
    expect(ADD_DEFAULT_ALLOWANCE_LAMPORTS).toBe(2n * ADD_TEMP_ACCOUNT_RENT_LAMPORTS);
  });

  it("addSolNeed is the allowance, one signature and the MIN_SOL_LAMPORTS reserve", () => {
    expect(addSolNeed(0n)).toBe(ADD_SIGNATURE_LAMPORTS + RESERVE);
    expect(addSolNeed(ADD_DEFAULT_ALLOWANCE_LAMPORTS)).toBe(NEED);
  });

  it("uses a live getMinimumBalanceForRentExemption result when an RPC has answered, otherwise the safety ceiling", async () => {
    const live = 1_640_840n;
    const connection = {
      getMinimumBalanceForRentExemption: async (space: number, commitment?: "confirmed") => {
        expect(space).toBe(maxAssociatedTokenAccountSpace());
        expect(commitment).toBe("confirmed");
        return Number(live);
      },
    };
    expect(await addAccountRentLamportsFromConnection(connection, maxAssociatedTokenAccountSpace())).toBe(live);
    expect(addAccountRentLamports(live)).toBe(live);
    expect(addAccountRentLamports()).toBe(ADD_TEMP_ACCOUNT_RENT_LAMPORTS);
    expect(addAccountRentLamports(null)).toBe(ADD_TEMP_ACCOUNT_RENT_LAMPORTS);
  });

  it("Max for a native SOL add is the wallet minus that need, and 0 when the wallet cannot cover it", () => {
    expect(maxNativeSolAddLamports(NEED + 50_000_000n)).toBe(50_000_000n);
    expect(maxNativeSolAddLamports(NEED)).toBe(0n);
    expect(maxNativeSolAddLamports(NEED - 1n)).toBe(0n);
    expect(maxNativeSolAddLamports(0n)).toBe(0n);
    // A 2 SOL wallet: Max leaves the reserve and the default fees, so the server will not reject it.
    expect(maxNativeSolAddLamports(2_000_000_000n)).toBe(2_000_000_000n - NEED);
    expect(2_000_000_000n - maxNativeSolAddLamports(2_000_000_000n)).toBe(NEED);
  });

  it("an explicit allowance is used when the caller already knows the add's rent", () => {
    expect(maxNativeSolAddLamports(100_000_000n, 1_000n, 10_000n)).toBe(100_000_000n - (1_000n + ADD_SIGNATURE_LAMPORTS + 10_000n));
  });

  it("Max also withholds rent for pool-token ATAs the add will create", () => {
    const rent = ADD_TEMP_ACCOUNT_RENT_LAMPORTS;
    const bothHeld = [
      { kind: "token", mint: POOL_A, account: "ataA" },
      { kind: "token", mint: POOL_B, account: "ataB" },
      { kind: "native", mint: "So11111111111111111111111111111111111111112", account: null },
    ];
    expect(missingPoolAtaRentLamports([POOL_A, POOL_B], bothHeld)).toBe(0n);
    expect(addMaxAllowanceLamports([POOL_A, POOL_B], bothHeld)).toBe(2n * rent);

    const noneHeld = [{ kind: "native", mint: "So11111111111111111111111111111111111111112", account: null }];
    expect(missingPoolAtaRentLamports([POOL_A, POOL_B], noneHeld)).toBe(2n * rent);
    expect(addMaxAllowanceLamports([POOL_A, POOL_B], noneHeld)).toBe(4n * rent);

    const oneHeld = [{ kind: "token", mint: POOL_A, account: "ataA" }];
    expect(missingPoolAtaRentLamports([POOL_A, POOL_B], oneHeld)).toBe(rent);
    expect(addMaxAllowanceLamports([POOL_A, POOL_B], oneHeld)).toBe(3n * rent);

    // A token row without an account, or a native row with the same mint, does not count as an existing ATA.
    const emptyAccount = [{ kind: "token", mint: POOL_A, account: null }];
    expect(missingPoolAtaRentLamports([POOL_A], emptyAccount)).toBe(rent);
    const live = 1_640_840n;
    expect(missingPoolAtaRentLamports([POOL_A], noneHeld, live)).toBe(live);
    expect(addMaxAllowanceLamports([POOL_A], noneHeld, live)).toBe(3n * live);
  });
});

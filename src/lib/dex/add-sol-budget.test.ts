import { describe, expect, it } from "vitest";
import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";
import {
  ADD_DEFAULT_ALLOWANCE_LAMPORTS, ADD_SIGNATURE_LAMPORTS, ADD_TEMP_ACCOUNT_RENT_LAMPORTS,
  addSolNeed, maxNativeSolAddLamports,
} from "./add-sol-budget";

const RESERVE = BigInt(MIN_SOL_LAMPORTS);
const NEED = ADD_DEFAULT_ALLOWANCE_LAMPORTS + ADD_SIGNATURE_LAMPORTS + RESERVE;

describe("shared Add SOL budget", () => {
  it("addSolNeed is the allowance, one signature and the MIN_SOL_LAMPORTS reserve", () => {
    expect(ADD_DEFAULT_ALLOWANCE_LAMPORTS).toBe(2n * ADD_TEMP_ACCOUNT_RENT_LAMPORTS);
    expect(addSolNeed(0n)).toBe(ADD_SIGNATURE_LAMPORTS + RESERVE);
    expect(addSolNeed(ADD_DEFAULT_ALLOWANCE_LAMPORTS)).toBe(NEED);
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
});

import type { Connection } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { ORCA_POSITION_ACCOUNT_LAMPORTS, orcaPositionRent } from "./open.server";

const rentAt = (perByte: number) => ({ getMinimumBalanceForRentExemption: async (size: number) => (128 + size) * perByte }) as unknown as Connection;

describe("orcaPositionRent", () => {
  it("quotes what the Whirlpool program really funds the position with, not the lower RPC minimum", async () => {
    // Mainnet 2026-11-30: 5080 lamports/byte; the program funds the Position PDA with 3,953,280 (seen in simulation and on live positions).
    expect(await orcaPositionRent(rentAt(5080))).toBe(ORCA_POSITION_ACCOUNT_LAMPORTS + 1_676_400n + 1_513_840n);
    expect(await orcaPositionRent(rentAt(5080))).toBe(7_143_520n);
  });

  it("follows the RPC minimum when it is above the observed position funding", async () => {
    expect(await orcaPositionRent(rentAt(20_000))).toBe(BigInt((344 + 330 + 298) * 20_000));
  });
});

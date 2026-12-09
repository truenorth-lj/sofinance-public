import { describe, expect, it } from "vitest";
import { signTestnetSteps } from "./wallet-sign";

describe("signTestnetSteps", () => {
  it("refuses a Base mainnet step before looking for a wallet", async () => {
    await expect(signTestnetSteps([{ chainId: 8453, to: "0x0000000000000000000000000000000000000001", data: "0x" }]))
      .rejects.toThrow(/Base Sepolia/);
  });
});

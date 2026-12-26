import { describe, expect, it } from "vitest";
import { DexError } from "@/lib/dex/errors";
import { isMissingFeeAtaError, isMissingFeeAtaReason } from "./missing-fee-ata";

describe("missing fee ATA detection", () => {
  it("matches the engine error, its code, and the mapped DEX 422 message", () => {
    const engine = Object.assign(new Error("Protocol fee account for this input token is not set up, so it is unavailable as input right now. No transaction was built; please use another token."), {
      name: "SwapFeeAccountMissingError",
      code: "protocol_fee_account_missing",
    });
    expect(isMissingFeeAtaError(engine)).toBe(true);
    expect(isMissingFeeAtaError(new DexError("INPUT_TOKEN_UNSUPPORTED", engine.message))).toBe(true);
    expect(isMissingFeeAtaReason(engine.message)).toBe(true);
    expect(isMissingFeeAtaError(new DexError("INPUT_TOKEN_UNSUPPORTED", "Use one of the pool's tokens, SOL, USDC or USDT for this deposit."))).toBe(false);
  });
});

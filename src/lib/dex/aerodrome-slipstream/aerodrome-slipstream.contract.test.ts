import { getAddress } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AERODROME_POSITION_MANAGER, PERMIT2, basePoolById } from "@sofinance/engine/protocols/base-cl";
import type { OpenRequest } from "../adapter";
import { describeDexContract } from "../__contract__/dex-contract";
import { aerodromeSlipstreamModule } from "./module";

const fixture = vi.hoisted(() => {
  const owner = "0x2222222222222222222222222222222222222222";
  const holding = {
    tokenId: "7", owner, poolId: "0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6",
    tickLower: 0, tickUpper: 10, liquidity: "1000", owed0: "10", owed1: "10",
  };
  return {
    owner, holding,
    stranger: "0x3333333333333333333333333333333333333333",
    feeWallet: "0x1111111111111111111111111111111111111111",
  };
});

vi.mock("server-only", () => ({}));
vi.mock("./holdings.server", () => ({
  listHoldings: async (owner: string) => owner.toLowerCase() === fixture.owner.toLowerCase() ? [fixture.holding] : [],
  readHolding: async (tokenId: string) => tokenId === fixture.holding.tokenId ? fixture.holding : null,
}));

const pool = basePoolById("0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6")!;
const request: OpenRequest = {
  poolId: pool.poolId, owner: fixture.owner, slippageBps: 50,
  input: { token: pool.token1.address, amountRaw: "1000000" },
  range: { kind: "units", lower: 0, upper: 10 },
};

describeDexContract(aerodromeSlipstreamModule, {
  owner: fixture.owner,
  expectedPositionKeys: ["aerodrome-slipstream:7"],
  open: { request, expectedSteps: 3, expectedFeeBaseRaw: "0" },
  positionKey: "aerodrome-slipstream:7",
  stranger: fixture.stranger,
  addInput: { token: pool.token1.address, amountRaw: "1000000" },
  feeWallet: fixture.feeWallet,
  evmApproveSpender: PERMIT2,
  evmAllowedTargets: [PERMIT2, AERODROME_POSITION_MANAGER, pool.token1.address],
  blockedOpens: [
    { ...request, input: { token: getAddress("0x4444444444444444444444444444444444444444"), amountRaw: "1000000" } },
    { ...request, poolId: "0x" + "ab".repeat(20) },
    { ...request, range: { kind: "preset", presetId: "not-a-range" } },
  ],
});

describe("Aerodrome deposit fee", () => {
  beforeEach(() => { vi.unstubAllEnvs(); });
  it("charges nothing on a direct pool-token deposit that the range can hold", async () => {
    const adapter = await aerodromeSlipstreamModule.adapter!();
    const quote = await adapter.quoteOpen(request);
    expect(quote.platformFeeRaw).toBe("0");
    expect(quote.blockedReason).toBeUndefined();
  });
});

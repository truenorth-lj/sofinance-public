import { getAddress } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AERODROME_POSITION_MANAGER, basePoolById } from "@sofinance/engine/protocols/base-cl";
import { RHC_FEE_WALLET_ENV } from "@sofinance/engine/protocols/uniswap-v4/fee-recipient";
import type { OpenRequest } from "../adapter";
import { setBasePoolStateReader } from "@/lib/base-clmm/pool-state";
import { describeDexContract } from "../__contract__/dex-contract";
import { aerodromeSlipstreamModule } from "./module";

const fixture = vi.hoisted(() => {
  const owner = "0x2222222222222222222222222222222222222222";
  const holding = {
    tokenId: "7", owner, poolId: "0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6",
    tickLower: -20, tickUpper: -13, liquidity: "1000", owed0: "10", owed1: "10",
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

beforeEach(() => {
  setBasePoolStateReader(async (item) => ({ tick: item.tickCurrent, sqrtPriceX96: item.sqrtPriceX96 }));
});

const pool = basePoolById("0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6")!;
const request: OpenRequest = {
  poolId: pool.poolId, owner: fixture.owner, slippageBps: 50,
  input: { token: pool.token1.address, amountRaw: "1000000" },
  range: { kind: "units", lower: -20, upper: -13 },
};

describeDexContract(aerodromeSlipstreamModule, {
  owner: fixture.owner,
  expectedPositionKeys: ["aerodrome-slipstream:7"],
  open: { request, expectedSteps: 2, expectedFeeBaseRaw: "0" },
  positionKey: "aerodrome-slipstream:7",
  stranger: fixture.stranger,
  addInput: { token: pool.token1.address, amountRaw: "1000000" },
  feeWallet: fixture.feeWallet,
  evmApproveSpender: AERODROME_POSITION_MANAGER,
  evmAllowedTargets: [AERODROME_POSITION_MANAGER, pool.token0.address, pool.token1.address],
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

  it("fails closed when a swapped deposit has no fee wallet and still allows the direct deposit", async () => {
    vi.stubEnv(RHC_FEE_WALLET_ENV, "");
    const adapter = await aerodromeSlipstreamModule.adapter!();
    const direct = await adapter.quoteOpen(request);
    expect(direct.platformFeeRaw).toBe("0");
    const swapped = { ...request, input: { token: pool.token0.address, amountRaw: "1000000" } };
    const blocked = await adapter.quoteOpen(swapped);
    expect(blocked.blockedReason).toMatch(/fee wallet/i);
    expect(blocked.platformFeeRaw).toBe("0");
    await expect(adapter.prepareOpen(swapped, { step: 1, priorSignatures: [] })).rejects.toMatchObject({ code: "MISCONFIGURED" });
  });

  it("keeps the first open plan when a later step would otherwise re-read the price", async () => {
    const adapter = await aerodromeSlipstreamModule.adapter!();
    const first = await adapter.prepareOpen(request, { step: 1, priorSignatures: [] });
    expect(first.planToken).toEqual(expect.any(String));
    setBasePoolStateReader(async () => { throw new Error("rpc down"); });
    await expect(adapter.prepareOpen(request, { step: 2, priorSignatures: ["0xabc"] })).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    const second = await adapter.prepareOpen(request, { step: 2, priorSignatures: ["0xabc"], planToken: first.planToken });
    expect(second.prepared.kind).toBe("evm-tx");
    await expect(adapter.prepareOpen(
      { ...request, input: { ...request.input, amountRaw: "2" } },
      { step: 2, priorSignatures: ["0xabc"], planToken: first.planToken },
    )).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });
});

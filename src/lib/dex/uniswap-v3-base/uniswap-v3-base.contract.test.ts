import { getAddress } from "viem";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UNISWAP_V3_POSITION_MANAGER, basePoolById } from "@sofinance/engine/protocols/base-cl";
import type { OpenRequest } from "../adapter";
import { setBasePoolStateReader } from "@/lib/base-clmm/pool-state";
import { describeDexContract } from "../__contract__/dex-contract";
import { uniswapV3BaseModule } from "./module";

const fixture = vi.hoisted(() => {
  const owner = "0x2222222222222222222222222222222222222222";
  const holding = {
    tokenId: "7", owner, poolId: "0xd56da2b74ba826f19015e6b7dd9dae1903e85da1",
    tickLower: 4, tickUpper: 12, liquidity: "1000", owed0: "10", owed1: "10",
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

const pool = basePoolById("0xd56da2b74ba826f19015e6b7dd9dae1903e85da1")!;
const request: OpenRequest = {
  poolId: pool.poolId, owner: fixture.owner, slippageBps: 50,
  input: { token: pool.token1.address, amountRaw: "1000000" },
  range: { kind: "units", lower: 4, upper: 12 },
};

describeDexContract(uniswapV3BaseModule, {
  owner: fixture.owner,
  expectedPositionKeys: ["uniswap-v3-base:7"],
  open: { request, expectedSteps: 2, expectedFeeBaseRaw: "0" },
  positionKey: "uniswap-v3-base:7",
  stranger: fixture.stranger,
  addInput: { token: pool.token1.address, amountRaw: "1000000" },
  feeWallet: fixture.feeWallet,
  evmApproveSpender: UNISWAP_V3_POSITION_MANAGER,
  evmAllowedTargets: [UNISWAP_V3_POSITION_MANAGER, pool.token0.address, pool.token1.address],
  blockedOpens: [
    { ...request, input: { token: getAddress("0x4444444444444444444444444444444444444444"), amountRaw: "1000000" } },
    { ...request, poolId: "0x" + "ab".repeat(20) },
    { ...request, range: { kind: "preset", presetId: "not-a-range" } },
  ],
});

describe("Uniswap v3 deposit fee", () => {
  beforeEach(() => { vi.unstubAllEnvs(); });
  it("charges nothing on a direct pool-token deposit that the range can hold", async () => {
    const adapter = await uniswapV3BaseModule.adapter!();
    const quote = await adapter.quoteOpen(request);
    expect(quote.platformFeeRaw).toBe("0");
    expect(quote.blockedReason).toBeUndefined();
  });
});

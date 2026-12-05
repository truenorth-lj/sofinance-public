import { describe, expect, it, vi } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import type { OpenRequest } from "../adapter";
import { describeDexContract } from "../__contract__/dex-contract";
import {
  createByrealFakeChain, DEPOSIT_RAW, FEE_WALLET, HELD_MINT, HELD_RANGE, NEW_POSITION_MINT, OWNER, POOL, SPCX, SPCXX, STRANGER,
} from "./byreal-clmm.money.fixtures";
import { byrealClmmModule } from "./module";

const chain = vi.hoisted(() => ({ current: undefined as { connection: unknown } | undefined }));

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/rpc")>()),
  rpcConnection: () => chain.current!.connection,
}));

/**
 * Byreal CLMM against the shared DEX contract, offline. The open is a one-sided deposit of SPCX
 * into a range above the pool price, so the swap fee applies to a zero base.
 */
const base = { poolId: POOL, owner: OWNER, input: { token: SPCX, amountRaw: DEPOSIT_RAW }, slippageBps: 50, cosigner: NEW_POSITION_MINT } as const;
const request: OpenRequest = { ...base, range: { kind: "units", lower: HELD_RANGE.tickLower, upper: HELD_RANGE.tickUpper } };

describeDexContract(byrealClmmModule, {
  owner: OWNER,
  setup: () => {
    chain.current = createByrealFakeChain({ autoLand: true });
    vi.stubEnv("SOFINANCE_FEE_WALLET", FEE_WALLET);
    vi.stubEnv("SOFINANCE_FEE_BPS", "10");
    return () => vi.unstubAllEnvs();
  },
  expectedPositionKeys: [`byreal-clmm:${HELD_MINT}`],
  open: { request, expectedSteps: 2, expectedFeeBaseRaw: "0" },
  positionKey: `byreal-clmm:${HELD_MINT}`,
  stranger: STRANGER,
  addInput: { token: SPCX, amountRaw: DEPOSIT_RAW },
  blockedOpens: [
    { ...base, input: { token: NATIVE_SOL_MINT, amountRaw: "1000000" }, range: request.range },
    { ...base, poolId: "11111111111111111111111111111111", range: request.range },
    { ...base, range: { kind: "preset", presetId: "not-a-range" } },
  ],
  feeWallet: FEE_WALLET,
  mintPrograms: { [SPCX]: "token-2022", [SPCXX]: "token-2022", [USDC_MINT]: "spl-token" },
});

describe("Byreal USDC swap fee", () => {
  it("quotes floor(spend * 10 / 10000) when the range spans the current price", async () => {
    chain.current = createByrealFakeChain();
    vi.stubEnv("SOFINANCE_FEE_WALLET", FEE_WALLET);
    vi.stubEnv("SOFINANCE_FEE_BPS", "10");
    const create = byrealClmmModule.adapter;
    if (!create) throw new Error("Byreal adapter is not registered");
    const adapter = await create();
    const spend = 1_000_000n;
    const quote = await adapter.quoteOpen({
      poolId: POOL, owner: OWNER, slippageBps: 50, cosigner: NEW_POSITION_MINT,
      input: { token: USDC_MINT, amountRaw: spend.toString() },
      range: { kind: "units", lower: 46_000, upper: 46_120 },
    });
    expect(quote.blockedReason).toBeUndefined();
    expect(quote.rangeSide).toBe("inside");
    expect(quote.platformFeeRaw).toBe(((spend * 10n) / 10_000n).toString());
  });
});

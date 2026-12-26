import { describe, expect, it, vi } from "vitest";
import { Keypair, type Connection } from "@solana/web3.js";
import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";

vi.mock("server-only", () => ({}));

import { DexError, DexUnsupportedError } from "./errors";
import {
  buildClmmTwoStepOpenMethods, clmmCosignerOf, prepareClmmTwoStepOpen, quoteClmmTwoStepOpen, type ClmmTwoStepOpenVenue,
} from "./clmm-two-step-open.server";
import { OPEN_NETWORK_FEE_LAMPORTS } from "./solana-step.server";

const OWNER = Keypair.generate().publicKey.toBase58();
const COSIGNER = Keypair.generate().publicKey.toBase58();
const POOL_ID = Keypair.generate().publicKey.toBase58();
const RENT_EXEMPT = 2_039_280;

const request = {
  poolId: POOL_ID, owner: OWNER, range: { kind: "units" as const, lower: 6, upper: 26 },
  input: { token: Keypair.generate().publicKey.toBase58(), amountRaw: "1000000" }, slippageBps: 50, cosigner: COSIGNER,
};

const connection = {
  getMinimumBalanceForRentExemption: async () => RENT_EXEMPT,
} as unknown as Connection;

type Pool = { poolId: string };
type Plan = { platformFeeRaw: bigint; tickLower: number; tickUpper: number };

const ORCA_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "NEEDS_NEW_SHARED_ACCOUNT", "INPUT_TOKEN_UNSUPPORTED"]);
const BYREAL_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "INPUT_TOKEN_UNSUPPORTED"]);

function venue(overrides: Partial<ClmmTwoStepOpenVenue<{ connection: Connection }, Pool, Plan>> = {}): ClmmTwoStepOpenVenue<{ connection: Connection }, Pool, Plan> {
  return {
    copy: {
      missingCosigner: "Opening an Orca position needs the public key of a fresh position NFT mint created in your browser.",
      invalidStep: (step) => `An Orca open has 2 steps; step ${step} does not exist.`,
    },
    quoteBlocking: ORCA_BLOCKING,
    readPool: async () => ({ poolId: POOL_ID }),
    requestRange: () => ({ tickLower: 6, tickUpper: 26 }),
    quotedRange: () => ({ range: { lowerPrice: 1.1, upperPrice: 1.2, units: 20, tickLower: 6, tickUpper: 26 }, rangeSide: "inside" }),
    planDeposit: async (_deps, _request, _pool, range) => ({ platformFeeRaw: 504n, tickLower: range.tickLower, tickUpper: range.tickUpper }),
    quoteRent: async () => ({ positionLamports: 3_000_000n, nonRefundableLamports: 0n, tokenAccountLamports: 2_039_280n, totalLamports: 5_039_280n }),
    buildSetup: async () => ({
      transaction: "setup-tx", lastValidBlockHeight: 99,
      rent: { tokenAccounts: [{ mint: "mint-b", rentLamports: 2_039_280n }] },
    }),
    readEmptyOwnedRange: async () => ({ tickLower: 8, tickUpper: 28 }),
    buildDeposit: async () => ({ transaction: "deposit-tx", lastValidBlockHeight: 100 }),
    openRanges: (_pool, poolId) => ({ poolId, decimals: { a: 8 }, presets: [], currentUnit: 16 }),
    ...overrides,
  };
}

describe("clmmCosignerOf", () => {
  it("returns the canonical mint and keeps the venue's missing-key copy", () => {
    expect(clmmCosignerOf(request, "missing")).toBe(COSIGNER);
    expect(() => clmmCosignerOf({ ...request, cosigner: undefined }, "Opening an Orca position needs the public key of a fresh position NFT mint created in your browser."))
      .toThrow("Opening an Orca position needs the public key of a fresh position NFT mint created in your browser.");
    expect(() => clmmCosignerOf({ ...request, cosigner: "not-a-key" }, "missing")).toThrow("The position key is not a valid Solana address.");
    expect(() => clmmCosignerOf({ ...request, cosigner: OWNER }, "missing")).toThrow("The position key must be a fresh keypair, not your wallet.");
  });
});

describe("quoteClmmTwoStepOpen", () => {
  it("quotes range, rent, fee and SOL parts from the venue, including non-refundable tick-array rent", async () => {
    const quote = await quoteClmmTwoStepOpen({ connection }, request, venue({
      quoteRent: async () => ({ positionLamports: 4n, nonRefundableLamports: 7n, tokenAccountLamports: 3n, totalLamports: 14n }),
    }));
    expect(quote).toMatchObject({
      poolId: POOL_ID, steps: 2, rangeSide: "inside", platformFeeRaw: "504",
      range: { tickLower: 6, tickUpper: 26, units: 20 },
      rent: { refundableLamports: "4", nonRefundableLamports: "7", tokenAccountLamports: "3" },
    });
    expect(quote.sol).toEqual({
      networkFeeLamports: OPEN_NETWORK_FEE_LAMPORTS.toString(),
      swapAccountsLamports: String(2n * BigInt(RENT_EXEMPT)),
      reserveLamports: String(MIN_SOL_LAMPORTS),
    });
    expect(quote.blockedReason).toBeUndefined();
  });

  it("reports a blocking DexError as blockedReason and keeps the quoted range when it was already priced", async () => {
    const blocked = await quoteClmmTwoStepOpen({ connection }, request, venue({
      planDeposit: async () => { throw new DexError("NEEDS_NEW_SHARED_ACCOUNT", "needs a tick array"); },
    }));
    expect(blocked).toMatchObject({
      blockedReason: "needs a tick array", steps: 2, platformFeeRaw: "0",
      range: { tickLower: 6, tickUpper: 26 },
      rent: { refundableLamports: "0", nonRefundableLamports: "0" },
    });
    expect(blocked.rent).not.toHaveProperty("tokenAccountLamports");
  });

  it("uses a zero range when the pool could not be priced, and throws codes outside QUOTE_BLOCKING", async () => {
    const unread = await quoteClmmTwoStepOpen({ connection }, request, venue({
      readPool: async () => { throw new DexError("UNSUPPORTED", "not listed"); },
    }));
    expect(unread).toMatchObject({ blockedReason: "not listed", range: { lowerPrice: 0, upperPrice: 0, units: 0 } });

    await expect(quoteClmmTwoStepOpen({ connection }, request, venue({
      quoteBlocking: BYREAL_BLOCKING,
      planDeposit: async () => { throw new DexError("NEEDS_NEW_SHARED_ACCOUNT", "needs a tick array"); },
    }))).rejects.toMatchObject({ code: "NEEDS_NEW_SHARED_ACCOUNT" });

    await expect(quoteClmmTwoStepOpen({ connection }, request, venue({
      planDeposit: async () => { throw new DexError("INSUFFICIENT_FUNDS", "not enough"); },
    }))).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
  });
});

describe("prepareClmmTwoStepOpen", () => {
  it("builds step 1 with the cosigner, created token accounts, and the setup transaction", async () => {
    const buildSetup = vi.fn(async () => ({
      transaction: "setup-tx", lastValidBlockHeight: 99,
      rent: { tokenAccounts: [{ mint: "mint-b", rentLamports: 11n }] },
    }));
    const step = await prepareClmmTwoStepOpen({ connection }, request, { step: 1, priorSignatures: [] }, venue({ buildSetup }));
    expect(step).toEqual({
      step: 1, of: 2, label: "Create the position (step 1 of 2)", done: false, planToken: COSIGNER,
      prepared: { kind: "solana-tx", transaction: "setup-tx", lastValidBlockHeight: 99, cosignRef: COSIGNER, positionMint: COSIGNER },
      createsTokenAccounts: [{ mint: "mint-b", rentLamports: "11" }],
    });
    expect(buildSetup).toHaveBeenCalledWith({ connection }, expect.objectContaining({ tickLower: 6, tickUpper: 26 }), OWNER, COSIGNER);
  });

  it("omits createsTokenAccounts when step 1 creates none", async () => {
    const step = await prepareClmmTwoStepOpen({ connection }, request, { step: 1, priorSignatures: [] }, venue({
      buildSetup: async () => ({ transaction: "setup-tx", lastValidBlockHeight: 99, rent: { tokenAccounts: [] } }),
    }));
    expect(step.createsTokenAccounts).toBeUndefined();
  });

  it("builds step 2 from the position's on-chain range, not the request, and accepts planToken or the request cosigner", async () => {
    const planDeposit = vi.fn(async (_deps, _request, _pool, range) => ({ platformFeeRaw: 1n, ...range }));
    const fromPlan = await prepareClmmTwoStepOpen({ connection }, request, { step: 2, priorSignatures: ["sig"], planToken: COSIGNER }, venue({ planDeposit }));
    expect(fromPlan).toEqual({
      step: 2, of: 2, label: "Deposit into the position (step 2 of 2)", done: true,
      prepared: { kind: "solana-tx", transaction: "deposit-tx", lastValidBlockHeight: 100, positionMint: COSIGNER },
    });
    expect(planDeposit).toHaveBeenCalledWith({ connection }, request, { poolId: POOL_ID }, { tickLower: 8, tickUpper: 28 });

    const fromRequest = await prepareClmmTwoStepOpen({ connection }, request, { step: 2, priorSignatures: ["sig"] }, venue());
    expect(fromRequest.prepared).toMatchObject({ positionMint: COSIGNER });
  });

  it("refuses a missing step-2 position key, a bad step, and a missing cosigner with the venue copy", async () => {
    await expect(prepareClmmTwoStepOpen({ connection }, { ...request, cosigner: undefined }, { step: 2, priorSignatures: [] }, venue()))
      .rejects.toMatchObject({ code: "INVALID_REQUEST", message: "Step 2 of 2 needs the position created in step 1." });
    await expect(prepareClmmTwoStepOpen({ connection }, request, { step: 3, priorSignatures: [] }, venue()))
      .rejects.toMatchObject({ code: "INVALID_REQUEST", message: "An Orca open has 2 steps; step 3 does not exist." });
    await expect(prepareClmmTwoStepOpen({ connection }, { ...request, cosigner: undefined }, { step: 1, priorSignatures: [] }, venue()))
      .rejects.toMatchObject({ message: "Opening an Orca position needs the public key of a fresh position NFT mint created in your browser." });
  });
});

describe("buildClmmTwoStepOpenMethods", () => {
  it("gates quote, ranges and prepare on the open capability, then runs them through the venue guard", async () => {
    const allowed = vi.fn(async (capability: { supported: boolean }) => {
      if (!capability.supported) throw new DexUnsupportedError();
    });
    let guardedCalls = 0;
    const guarded = async <T>(run: () => Promise<T>) => { guardedCalls += 1; return run(); };
    const methods = buildClmmTwoStepOpenMethods({
      allowed, caps: { open: { supported: true } }, deps: () => ({ connection }), guarded,
    }, venue());
    await expect(methods.quoteOpen!(request)).resolves.toMatchObject({ steps: 2, platformFeeRaw: "504" });
    await expect(methods.openRanges!(POOL_ID)).resolves.toMatchObject({ poolId: POOL_ID, currentUnit: 16 });
    await expect(methods.prepareOpen!(request, { step: 1, priorSignatures: [] })).resolves.toMatchObject({ step: 1, planToken: COSIGNER });
    expect(allowed).toHaveBeenCalledTimes(3);
    expect(guardedCalls).toBe(3);

    const closed = buildClmmTwoStepOpenMethods({
      allowed, caps: { open: { supported: false } }, deps: () => ({ connection }), guarded,
    }, venue());
    await expect(closed.quoteOpen!(request)).rejects.toBeInstanceOf(DexUnsupportedError);
  });
});

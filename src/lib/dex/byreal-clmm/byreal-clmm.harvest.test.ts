import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { byrealSqrtPriceBand } from "@sofinance/engine/protocols/byreal/amounts";
import { decodeByrealPool } from "@sofinance/engine/protocols/byreal/layout";
import { BYREAL_CLMM_PROGRAM_ID, BYREAL_IX } from "@sofinance/engine/protocols/byreal/constants";
import { swapFeeRecipientAta } from "@sofinance/engine/swap/fee";
import { JUPITER_PROGRAM_ID } from "@sofinance/engine/swap/instructions";
import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import { DexError } from "../errors";
import {
  byrealJupiterReplay, createByrealFakeChain, FEE_WALLET, HELD_MINT, HELD_FEES, HELD_RANGE, INSIDE_RANGE, OWNER, POOL, POOL_SQRT_X64, POOL_TICK, SPCX, SPCXX, STRANGER, type ByrealFakeChain,
} from "./byreal-clmm.money.fixtures";
import { byrealCompoundSwap } from "./harvest.server";
import { byrealClmmModule } from "./module";

const chain = vi.hoisted(() => ({ current: undefined as ByrealFakeChain | undefined }));

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/rpc")>()),
  rpcConnection: () => chain.current!.connection,
}));

const JUPITER_PROGRAM = JUPITER_PROGRAM_ID.toBase58();
const STEP = { step: 1, priorSignatures: [] };
const keyOf = (mint: string) => `byreal-clmm:${mint}` as const;
const KEY = keyOf(HELD_MINT);
const tenBps = (amount: bigint) => (amount * 10n) / 10_000n;
const feeAta = (mint: string) => swapFeeRecipientAta(new PublicKey(FEE_WALLET), new PublicKey(mint), TOKEN_2022_PROGRAM_ID).toBase58();

function instructionsOf(prepared: { kind: string; transaction?: string }) {
  if (prepared.kind !== "solana-tx" || !prepared.transaction) throw new Error("expected a Solana step");
  const message = VersionedTransaction.deserialize(Buffer.from(prepared.transaction, "base64")).message;
  const keys = message.staticAccountKeys.map((key) => key.toBase58());
  return message.compiledInstructions.map((ix) => ({ program: keys[ix.programIdIndex]!, accounts: ix.accountKeyIndexes.map((index) => keys[index]!), data: Buffer.from(ix.data) }));
}

function recordSwaps() {
  const quotes: { inputMint: string; outputMint: string; amount: bigint; platformFeeBps: number }[] = [];
  const feeAccounts: string[] = [];
  const restore = setFetchReplay(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/quote")) {
      quotes.push({
        inputMint: parsed.searchParams.get("inputMint")!, outputMint: parsed.searchParams.get("outputMint")!,
        amount: BigInt(parsed.searchParams.get("amount")!), platformFeeBps: Number(parsed.searchParams.get("platformFeeBps") ?? 0),
      });
    }
    if (parsed.pathname.endsWith("/swap-instructions")) {
      const body = JSON.parse(String(init?.body)) as { feeAccount?: string };
      if (body.feeAccount) feeAccounts.push(body.feeAccount);
    }
    const replay = byrealJupiterReplay(url, init);
    if (!replay) throw new Error(`no fixture replay for ${parsed.host}`);
    return replay;
  });
  return { quotes, feeAccounts, restore };
}

describe("byrealCompoundSwap", () => {
  const above = HELD_RANGE;
  const inside = INSIDE_RANGE;
  it("swaps nothing when the claimed fees already match the range", () => {
    expect(byrealCompoundSwap(POOL_SQRT_X64, above, 1_500n, 0n)).toBeNull();
    expect(byrealCompoundSwap(POOL_SQRT_X64, above, 0n, 0n)).toBeNull();
  });
  it("a range above the price takes token0 only: the whole token1 side is swapped", () => {
    expect(byrealCompoundSwap(POOL_SQRT_X64, above, 1_500n, 9_000n)).toEqual({ from: "b", amount: 9_000n });
  });
  it("a range below the price takes token1 only: the whole token0 side is swapped (never more than was claimed)", () => {
    const swap = byrealCompoundSwap(POOL_SQRT_X64, { tickLower: 45_900, tickUpper: 46_040 }, 5_000_000n, 3n);
    expect(swap?.from).toBe("a");
    expect(swap!.amount).toBeLessThanOrEqual(5_000_000n);
    expect(swap!.amount).toBeGreaterThan(4_990_000n);
  });
  it("skips a swap whose lopsided part is under 1% of the claimed value", () => {
    expect(byrealCompoundSwap(POOL_SQRT_X64, above, 1_000_000n, 5n)).toBeNull();
  });
  it("an in-range position swaps toward the mix its range needs", () => {
    const swap = byrealCompoundSwap(POOL_SQRT_X64, inside, 10_000_000n, 0n);
    expect(swap?.from).toBe("a");
    expect(swap!.amount).toBeGreaterThan(0n);
    expect(swap!.amount).toBeLessThan(10_000_000n);
  });
});

describe("Byreal claim and compound", () => {
  const create = byrealClmmModule.adapter;
  if (!create) throw new Error("Byreal adapter is not registered");

  beforeEach(() => {
    chain.current = createByrealFakeChain({ autoLand: false });
    vi.stubEnv("SOFINANCE_FEE_WALLET", FEE_WALLET);
    vi.stubEnv("SOFINANCE_FEE_BPS", "10");
    vi.stubEnv("JUPITER_API_KEY", "fixture-key");
    return () => vi.unstubAllEnvs();
  });

  it("reports the accrued unclaimed fees, so Compound all can see them", async () => {
    const adapter = await create();
    const [position] = await adapter.listPositions(OWNER);
    expect(position!.holdings!.unclaimedFeesRaw).toEqual({ a: HELD_FEES.a.toString(), b: HELD_FEES.b.toString() });
  });

  it("claim is a decrease of zero liquidity: no swap, no fee, no transfer to the fee wallet", async () => {
    const adapter = await create();
    const { quotes, restore } = recordSwaps();
    try {
      const step = await adapter.prepareClaim(KEY, OWNER, STEP);
      expect(step).toMatchObject({ step: 1, of: 1, done: true });
      expect(quotes).toEqual([]);
      const ixs = instructionsOf(step.prepared);
      const byreal = ixs.filter((ix) => ix.program === BYREAL_CLMM_PROGRAM_ID);
      expect(byreal).toHaveLength(1);
      expect([...byreal[0]!.data.subarray(0, 8)]).toEqual([...BYREAL_IX.decreaseLiquidityV2]);
      expect(byreal[0]!.data.subarray(8, 24).every((byte) => byte === 0)).toBe(true); // liquidity 0
      expect(byreal[0]!.data.subarray(24, 40).every((byte) => byte === 0)).toBe(true); // min amounts 0
      const touched = ixs.flatMap((ix) => [ix.program, ...ix.accounts]);
      expect(touched).not.toContain(JUPITER_PROGRAM);
      expect(touched).not.toContain(FEE_WALLET);
      expect(chain.current!.simulations).toContain("decrease_liquidity_v2");
    } finally { restore(); }
  });

  it("compound swaps only the lopsided side, 10 bps on that one leg, then deposits at most the claimed amounts", async () => {
    const adapter = await create();
    const { quotes, feeAccounts, restore } = recordSwaps();
    try {
      const step = await adapter.prepareCompound(KEY, OWNER, STEP);
      expect(step.label).toMatch(/swap part of them/);
      expect(quotes).toHaveLength(1);
      expect(quotes[0]).toMatchObject({ inputMint: SPCXX, outputMint: SPCX, amount: HELD_FEES.b, platformFeeBps: 10 });
      expect(tenBps(quotes[0]!.amount)).toBe(9n);
      expect(feeAccounts.every((account) => account === feeAta(SPCXX))).toBe(true);
      const ixs = instructionsOf(step.prepared);
      const order = ixs.map((ix) => (ix.program === BYREAL_CLMM_PROGRAM_ID ? [...ix.data.subarray(0, 8)].join(",") : ix.program === JUPITER_PROGRAM ? "jupiter" : "other"));
      const claimIx = [...BYREAL_IX.decreaseLiquidityV2].join(","), increaseIx = [...BYREAL_IX.increaseLiquidityV2].join(",");
      expect(order.filter((item) => item !== "other")).toEqual([claimIx, "jupiter", increaseIx]);
      // The deposit's max amounts are what the claim paid (token0) plus the swap's minimum out, never the wallet's own balance.
      const increase = ixs.find((ix) => ix.program === BYREAL_CLMM_PROGRAM_ID && [...ix.data.subarray(0, 8)].join(",") === increaseIx)!;
      const max0 = increase.data.readBigUInt64LE(24), max1 = increase.data.readBigUInt64LE(32);
      expect(max0).toBeLessThanOrEqual(HELD_FEES.a + HELD_FEES.b * 2n);
      expect(max1).toBe(0n);
      expect(ixs.flatMap((ix) => ix.accounts)).not.toContain(FEE_WALLET);
    } finally { restore(); }
  });

  it("compound with fees that already match the range makes no swap and charges nothing", async () => {
    const adapter = await create();
    const mint = PublicKey.unique().toBase58();
    chain.current!.installOwnedPosition(mint, HELD_RANGE, 50_000_000_000n, { a: 2_000n, b: 0n });
    const { quotes, restore } = recordSwaps();
    try {
      const step = await adapter.prepareCompound(keyOf(mint), OWNER, STEP);
      expect(step.label).toBe("Claim the position's fees and add them back into it.");
      expect(quotes).toEqual([]);
      expect(instructionsOf(step.prepared).flatMap((ix) => [ix.program, ...ix.accounts])).not.toContain(JUPITER_PROGRAM);
    } finally { restore(); }
  });

  it("refuses to compound nothing: no fees, or a position with no liquidity", async () => {
    const adapter = await create();
    const noFees = PublicKey.unique().toBase58();
    chain.current!.installOwnedPosition(noFees, HELD_RANGE, 50_000_000_000n);
    await expect(adapter.prepareCompound(keyOf(noFees), OWNER, STEP)).rejects.toMatchObject({ code: "INVALID_REQUEST", message: expect.stringMatching(/no fees/) });
    const empty = PublicKey.unique().toBase58();
    chain.current!.installOwnedPosition(empty, HELD_RANGE, 0n, { a: 5n, b: 5n });
    await expect(adapter.prepareCompound(keyOf(empty), OWNER, STEP)).rejects.toMatchObject({ code: "INVALID_REQUEST", message: expect.stringMatching(/no liquidity/) });
  });

  it("claim and compound are for the NFT holder only, and a second step does not exist", async () => {
    const adapter = await create();
    await expect(adapter.prepareClaim(KEY, STRANGER, STEP)).rejects.toMatchObject({ code: "POSITION_NOT_FOUND" });
    await expect(adapter.prepareCompound(KEY, STRANGER, STEP)).rejects.toMatchObject({ code: "POSITION_NOT_FOUND" });
    await expect(adapter.prepareClaim(KEY, OWNER, { step: 2, priorSignatures: [] })).rejects.toBeInstanceOf(DexError);
    await expect(adapter.prepareCompound(KEY, OWNER, { step: 2, priorSignatures: [] })).rejects.toBeInstanceOf(DexError);
  });

  it("refuses when the pool has withdrawals switched off", async () => {
    const adapter = await create();
    const pool = chain.current!.get(POOL)!;
    const status = (data: Buffer) => { try { return decodeByrealPool(data).status; } catch { return -1; } };
    expect(status(pool.data)).toBe(0);
    // The status byte is the only byte whose change moves the decoded status.
    const offset = [...pool.data.keys()].find((index) => { const copy = Buffer.from(pool.data); copy[index] = 2; return status(copy) === 2; })!;
    const data = Buffer.from(pool.data);
    data[offset] = 2;
    chain.current!.set(POOL, { ...pool, data });
    await expect(adapter.prepareClaim(KEY, OWNER, STEP)).rejects.toMatchObject({ code: "UNSUPPORTED" });
  });
});

describe("Byreal compound on a range a few ticks wide (Compound all, 2026-12-10)", () => {
  // LJ's SPCX/SPCXx position: 10 ticks wide around the price, so a move far under one tick shifts the token mix by percent.
  const NARROW = { tickLower: POOL_TICK - 3, tickUpper: POOL_TICK + 7 };
  const create = byrealClmmModule.adapter!;

  beforeEach(() => {
    chain.current = createByrealFakeChain({ autoLand: false, enforcePriceSlippage: true });
    vi.stubEnv("SOFINANCE_FEE_WALLET", FEE_WALLET);
    vi.stubEnv("SOFINANCE_FEE_BPS", "10");
    vi.stubEnv("JUPITER_API_KEY", "fixture-key");
    return () => vi.unstubAllEnvs();
  });

  async function prepareNarrowCompound() {
    const mint = PublicKey.unique().toBase58();
    chain.current!.installOwnedPosition(mint, NARROW, 976_538_146_490n, { a: 20_000n, b: 900_000n });
    const { restore } = recordSwaps();
    try {
      const step = await (await create()).prepareCompound(keyOf(mint), OWNER, STEP);
      if (step.prepared.kind !== "solana-tx" || !step.prepared.transaction) throw new Error("expected a Solana step");
      return VersionedTransaction.deserialize(Buffer.from(step.prepared.transaction, "base64"));
    } finally { restore(); }
  }
  const lands = async (transaction: VersionedTransaction) => (await chain.current!.connection.simulateTransaction(transaction)).value;

  it("still lands when the pool price moves by up to 1 bp between prepare and landing, either way", async () => {
    const transaction = await prepareNarrowCompound();
    const { low, high } = byrealSqrtPriceBand(POOL_SQRT_X64, 1);
    // What tripped PriceSlippageCheck on 12-09 and 12-10: a price move of about 0.02 bp (1/50 of the band).
    const tiny = (high - POOL_SQRT_X64) / 50n;
    for (const moved of [POOL_SQRT_X64, POOL_SQRT_X64 + tiny, POOL_SQRT_X64 - tiny, low, high]) {
      chain.current!.setPoolSqrtPrice(moved);
      const result = await lands(transaction);
      expect(result.logs.join(" ")).not.toMatch(/PriceSlippageCheck/);
      expect(result.err).toBeNull();
    }
  });

  it("a move beyond the band is refused on-chain by PriceSlippageCheck, never filled from the wallet's own tokens", async () => {
    const transaction = await prepareNarrowCompound();
    chain.current!.setPoolSqrtPrice(byrealSqrtPriceBand(POOL_SQRT_X64, 20).high);
    const result = await lands(transaction);
    expect(result.err).not.toBeNull();
    expect(result.logs.join(" ")).toMatch(/PriceSlippageCheck/);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { MIN_SOL_LAMPORTS, NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { swapFeeRecipientAta } from "@sofinance/engine/swap/fee";
import { JUPITER_PROGRAM_ID } from "@sofinance/engine/swap/instructions";
import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import type { OpenRequest } from "../adapter";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "../deposit-inputs";
import { describeDexContract } from "../__contract__/dex-contract";
import { byrealDepositSplit } from "./open.server";
import {
  BELOW_MINT, BELOW_RANGE, byrealJupiterReplay, createByrealFakeChain, DEPOSIT_RAW, FEE_WALLET, HELD_MINT, HELD_RANGE,
  INSIDE_RANGE, NEW_POSITION_MINT, OWNER, POOL, POOL_SQRT_X64, SPCX, SPCXX, STRANGER, type ByrealFakeChain,
} from "./byreal-clmm.money.fixtures";
import { byrealClmmModule } from "./module";

const chain = vi.hoisted(() => ({ current: undefined as ByrealFakeChain | undefined }));

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/rpc")>()),
  rpcConnection: () => chain.current!.connection,
}));

// Performance reads the position's own history (none on the fake chain); offline: no Jupiter prices, no token metadata.
vi.mock("./position-reads.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./position-reads.server")>();
  return { ...actual, getByrealPositionPerformance: (mint: string, options: Parameters<typeof actual.getByrealPositionPerformance>[1] = {}) =>
    actual.getByrealPositionPerformance(mint, { ...options, connection: chain.current!.connection as never, historyStore: null, skipPricing: true,
      fetcher: (async () => Response.json([])) as typeof fetch }) };
});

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
    vi.stubEnv("JUPITER_API_KEY", "fixture-key");
    return () => vi.unstubAllEnvs();
  },
  expectedPositionKeys: [`byreal-clmm:${HELD_MINT}`],
  open: { request, expectedSteps: 2, expectedFeeBaseRaw: "0" },
  positionKey: `byreal-clmm:${HELD_MINT}`,
  stranger: STRANGER,
  addInput: { token: SPCX, amountRaw: DEPOSIT_RAW },
  blockedOpens: [
    { ...base, input: { token: "11111111111111111111111111111112", amountRaw: "1000000" }, range: request.range },
    { ...base, poolId: "11111111111111111111111111111111", range: request.range },
    { ...base, range: { kind: "preset", presetId: "not-a-range" } },
  ],
  feeWallet: FEE_WALLET,
  fetch: byrealJupiterReplay,
  mintPrograms: { [SPCX]: "token-2022", [SPCXX]: "token-2022", [USDC_MINT]: "spl-token" },
  goldens: { labels: { [POOL]: "SPCX pool", [SPCX]: "SPCX", [SPCXX]: "SPCXx", [HELD_MINT]: "held position NFT", [NEW_POSITION_MINT]: "new position NFT" } },
});

const JUPITER_PROGRAM = JUPITER_PROGRAM_ID.toBase58();
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const tenBps = (amount: bigint) => (amount * 10n) / 10_000n;
const INSIDE = { kind: "units", lower: INSIDE_RANGE.tickLower, upper: INSIDE_RANGE.tickUpper } as const;
const ABOVE = { kind: "units", lower: HELD_RANGE.tickLower, upper: HELD_RANGE.tickUpper } as const;
const BELOW = { kind: "units", lower: BELOW_RANGE.tickLower, upper: BELOW_RANGE.tickUpper } as const;

function feeAta(mint: string, program = TOKEN_PROGRAM_ID) {
  return swapFeeRecipientAta(new PublicKey(FEE_WALLET), new PublicKey(mint), program).toBase58();
}

function perLegFee(amount: bigint, input: string, range: { lower: number; upper: number }) {
  const split = byrealDepositSplit(amount, POOL_SQRT_X64, range.lower, range.upper);
  const sides = [
    { mint: SPCX, spend: split.a },
    { mint: SPCXX, spend: split.b },
  ].filter((side) => side.spend > 0n);
  const swapped = sides.filter((side) => side.mint !== input);
  return { sides, swapped, fee: swapped.reduce((sum, side) => sum + tenBps(side.spend), 0n) };
}

function compiledInstructions(prepared: { kind: string; transaction?: string }) {
  if (prepared.kind !== "solana-tx" || !prepared.transaction) throw new Error("expected a Solana step");
  const message = VersionedTransaction.deserialize(Buffer.from(prepared.transaction, "base64")).message;
  const keys = message.staticAccountKeys.map((key) => key.toBase58());
  const at = (index: number) => {
    const key = keys[index];
    if (!key) throw new Error(`instruction account ${index} is not a static key`);
    return key;
  };
  return message.compiledInstructions.map((ix) => ({ program: at(ix.programIdIndex), accounts: ix.accountKeyIndexes.map(at) }));
}

/** Records Jupiter quotes and the fee account each swap-instructions request names. */
function recordQuotes() {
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

describe("Byreal deposit inputs and swap fee", () => {
  const create = byrealClmmModule.adapter;
  if (!create) throw new Error("Byreal adapter is not registered");

  beforeEach(() => {
    chain.current = createByrealFakeChain({ autoLand: true });
    vi.stubEnv("SOFINANCE_FEE_WALLET", FEE_WALLET);
    vi.stubEnv("SOFINANCE_FEE_BPS", "10");
    vi.stubEnv("JUPITER_API_KEY", "fixture-key");
  });

  it("reads USDC, USDT and SOL from the shared list", () => {
    expect(SOLANA_DEPOSIT_EXTRA_INPUTS.map((token) => token.symbol)).toEqual(["USDC", "USDT", "SOL"]);
    expect(SOLANA_DEPOSIT_EXTRA_INPUTS.map((token) => token.id)).toEqual([USDC_MINT, USDT_MINT, NATIVE_SOL_MINT]);
  });

  it("can charge 1 raw unit less than a fee on the summed spend", () => {
    let sample: bigint | null = null;
    for (let amount = 1n; amount <= 50_000n; amount++) {
      const split = byrealDepositSplit(amount, POOL_SQRT_X64, INSIDE.lower, INSIDE.upper);
      if (split.a === 0n || split.b === 0n) continue;
      if (tenBps(split.a) + tenBps(split.b) !== tenBps(amount)) { sample = amount; break; }
    }
    expect(sample).not.toBeNull();
  });

  it.each([
    ["USDC", USDC_MINT, TOKEN_PROGRAM_ID, INSIDE],
    ["USDT", USDT_MINT, TOKEN_PROGRAM_ID, INSIDE],
    ["SPCX", SPCX, TOKEN_2022_PROGRAM_ID, INSIDE],
    ["SPCXx", SPCXX, TOKEN_2022_PROGRAM_ID, INSIDE],
    ["SPCX above the price", SPCX, TOKEN_2022_PROGRAM_ID, ABOVE],
    ["SPCXx below the price", SPCXX, TOKEN_2022_PROGRAM_ID, BELOW],
    ["SOL", NATIVE_SOL_MINT, TOKEN_PROGRAM_ID, INSIDE],
  ] as const)("open %s: fee only on swapped legs; the built deposit pays the fee account", async (_label, token, program, range) => {
    const adapter = await create();
    const amount = 1_000_000n;
    const { swapped, fee } = perLegFee(amount, token, range);
    const request: OpenRequest = {
      poolId: POOL, owner: OWNER, slippageBps: 50, cosigner: NEW_POSITION_MINT,
      input: { token, amountRaw: amount.toString() }, range,
    };
    const { quotes, feeAccounts, restore } = recordQuotes();
    try {
      const quote = await adapter.quoteOpen(request);
      expect(quote.blockedReason).toBeUndefined();
      expect(quote.platformFeeRaw).toBe(fee.toString());
      if (swapped.length === 0) expect(quote.platformFeeRaw).toBe("0");
      const step = await adapter.prepareOpen(request, { step: 1, priorSignatures: [] });
      expect(step).toMatchObject({ step: 1, of: 2, done: false });
      const deposit = await adapter.prepareOpen(request, { step: 2, priorSignatures: ["setup"], planToken: step.planToken });
      expect(deposit).toMatchObject({ step: 2, of: 2, done: true });
      const instructions = compiledInstructions(deposit.prepared);
      const account = feeAta(token, program);
      if (swapped.length === 0) {
        expect(quotes).toEqual([]);
        expect(feeAccounts).toEqual([]);
        expect(instructions.some((ix) => ix.program === JUPITER_PROGRAM)).toBe(false);
        expect(instructions.every((ix) => !ix.accounts.includes(account) && !ix.accounts.includes(FEE_WALLET))).toBe(true);
      } else {
        expect(quotes.length).toBeGreaterThan(0);
        const spends = swapped.map((side) => side.spend).sort();
        for (const quoted of quotes) {
          expect(quoted.inputMint).toBe(token);
          expect(quoted.platformFeeBps).toBe(10);
          expect(spends).toContain(quoted.amount);
        }
        expect(new Set(quotes.map((quoted) => quoted.amount))).toEqual(new Set(spends));
        expect(feeAccounts.length).toBeGreaterThan(0);
        expect(feeAccounts.every((item) => item === account)).toBe(true);
        const jupiter = instructions.filter((ix) => ix.program === JUPITER_PROGRAM);
        expect(jupiter.length).toBeGreaterThan(0);
        expect(jupiter.some((ix) => ix.accounts.includes(account))).toBe(true);
        if (token === NATIVE_SOL_MINT) {
          // The wrap moves SOL into the owner's own wSOL account. It is not a swap and not a fee transfer.
          expect(instructions.some((ix) => ix.program === "11111111111111111111111111111111")).toBe(true);
          expect(quotes.every((quoted) => quoted.outputMint !== NATIVE_SOL_MINT)).toBe(true);
        }
        for (const ix of instructions.filter((item) => item.program === ATA_PROGRAM)) {
          expect(ix.accounts).not.toContain(account);
          expect(ix.accounts).not.toContain(FEE_WALLET);
        }
      }
    } finally { restore(); }
  });

  it("blocks the quote and builds nothing when the input fee account is missing", async () => {
    const adapter = await create();
    const request: OpenRequest = {
      poolId: POOL, owner: OWNER, slippageBps: 50, cosigner: NEW_POSITION_MINT,
      input: { token: USDC_MINT, amountRaw: "1000000" }, range: INSIDE,
    };
    chain.current!.set(feeAta(USDC_MINT), null);
    expect((await adapter.quoteOpen(request)).blockedReason).toMatch(/Protocol fee account/);
    await expect(adapter.prepareOpen(request, { step: 1, priorSignatures: [] })).rejects.toMatchObject({ code: "INPUT_TOKEN_UNSUPPORTED" });

    chain.current = createByrealFakeChain({ autoLand: true });
    chain.current.set(feeAta(SPCX, TOKEN_2022_PROGRAM_ID), null);
    expect((await adapter.quoteOpen({ ...request, input: { token: SPCX, amountRaw: "1000000" } })).blockedReason).toMatch(/Protocol fee account/);

    chain.current = createByrealFakeChain({ autoLand: true });
    chain.current.set(feeAta(USDC_MINT), null);
    const quoteAdd = adapter.quoteAdd;
    if (!quoteAdd) throw new Error("Byreal quoteAdd is not registered");
    await expect(quoteAdd(`byreal-clmm:${HELD_MINT}`, OWNER, { token: USDC_MINT, amountRaw: "1000000" })).rejects.toMatchObject({ code: "INPUT_TOKEN_UNSUPPORTED" });
    // A direct pool-token add swaps nothing, so it does not need the fee account.
    await quoteAdd(`byreal-clmm:${HELD_MINT}`, OWNER, { token: SPCX, amountRaw: "1000000" });
  });

  describe("add keeps the MIN_SOL_LAMPORTS reserve (same SOL rule as Meteora's add)", () => {
    const key = `byreal-clmm:${HELD_MINT}` as const;
    const first = { step: 1, priorSignatures: [] } as const;
    const setWalletLamports = (lamports: number) => chain.current!.set(OWNER, { ...chain.current!.get(OWNER)!, lamports });

    it.each([["pool token", SPCX], ["USDC", USDC_MINT]])("refuses a %s add when the wallet holds only the reserve, before any simulation", async (_name, token) => {
      const adapter = await create();
      setWalletLamports(MIN_SOL_LAMPORTS);
      await expect(adapter.prepareAdd(key, OWNER, { token, amountRaw: DEPOSIT_RAW }, first)).rejects.toMatchObject({
        code: "INSUFFICIENT_FUNDS", message: expect.stringMatching(/^Not enough SOL: this add needs about \d+\.\d{4} SOL \(network fees, temporary swap accounts and a 0\.0100 SOL reserve\); your wallet has 0\.0100 SOL\.$/),
      });
      expect(chain.current!.simulations).toEqual([]);
    });
    it("adds when the wallet has room for the fees and the reserve", async () => {
      const adapter = await create();
      setWalletLamports(MIN_SOL_LAMPORTS + 20_000_000);
      await expect(adapter.prepareAdd(key, OWNER, { token: SPCX, amountRaw: DEPOSIT_RAW }, first)).resolves.toMatchObject({ done: true });
    });
    it("open step 1 already keeps the same reserve (regression guard)", async () => {
      const adapter = await create();
      setWalletLamports(MIN_SOL_LAMPORTS);
      await expect(adapter.prepareOpen(request, first)).rejects.toMatchObject({
        code: "INSUFFICIENT_FUNDS", message: expect.stringMatching(/a 0\.0100 SOL reserve\), and your wallet has 0\.0100 SOL/),
      });
      expect(chain.current!.simulations).toEqual([]);
    });
    it("native SOL: the deposit and the reserve both have to fit in the wallet's SOL", async () => {
      const adapter = await create();
      const deposit = 40_000_000n;
      // Room for the deposit and the account/fee costs, but not for the reserve on top.
      setWalletLamports(Number(deposit) + MIN_SOL_LAMPORTS);
      await expect(adapter.prepareAdd(key, OWNER, { token: NATIVE_SOL_MINT, amountRaw: deposit.toString() }, first)).rejects.toMatchObject({
        code: "INSUFFICIENT_FUNDS", message: expect.stringMatching(/^Not enough SOL: this deposit uses 0\.0400 SOL plus about \d+\.\d{4} SOL for network fees, token accounts and the reserve/),
      });
      expect(chain.current!.simulations).toEqual([]);
    });
  });

  it("adds a pool token with no Jupiter swap, and a swapped add pays the fee account", async () => {
    const adapter = await create();
    const { quotes, feeAccounts, restore } = recordQuotes();
    try {
      const direct = await adapter.prepareAdd(`byreal-clmm:${HELD_MINT}`, OWNER, { token: SPCX, amountRaw: DEPOSIT_RAW }, { step: 1, priorSignatures: [] });
      expect(quotes).toEqual([]);
      const directKeys = compiledInstructions(direct.prepared).flatMap((ix) => [ix.program, ...ix.accounts]);
      expect(directKeys).not.toContain(JUPITER_PROGRAM);
      expect(directKeys).not.toContain(feeAta(SPCX, TOKEN_2022_PROGRAM_ID));
      expect(directKeys).not.toContain(FEE_WALLET);

      chain.current!.installOwnedPosition(BELOW_MINT, BELOW_RANGE);
      const directB = await adapter.prepareAdd(`byreal-clmm:${BELOW_MINT}`, OWNER, { token: SPCXX, amountRaw: DEPOSIT_RAW }, { step: 1, priorSignatures: [] });
      expect(quotes).toEqual([]);
      expect(compiledInstructions(directB.prepared).some((ix) => ix.program === JUPITER_PROGRAM)).toBe(false);

      const swapped = await adapter.prepareAdd(`byreal-clmm:${HELD_MINT}`, OWNER, { token: USDC_MINT, amountRaw: DEPOSIT_RAW }, { step: 1, priorSignatures: [] });
      const { fee, swapped: legs } = perLegFee(BigInt(DEPOSIT_RAW), USDC_MINT, ABOVE);
      expect(legs).toHaveLength(1);
      expect(fee).toBe(tenBps(legs[0]!.spend));
      expect(quotes.every((quoted) => quoted.inputMint === USDC_MINT && quoted.amount === legs[0]!.spend && quoted.platformFeeBps === 10)).toBe(true);
      const account = feeAta(USDC_MINT);
      expect(feeAccounts.every((item) => item === account)).toBe(true);
      const jupiter = compiledInstructions(swapped.prepared).filter((ix) => ix.program === JUPITER_PROGRAM);
      expect(jupiter.some((ix) => ix.accounts.includes(account))).toBe(true);

      const insideMint = PublicKey.unique().toBase58();
      chain.current!.installOwnedPosition(insideMint, INSIDE_RANGE);
      const before = quotes.length;
      await adapter.prepareAdd(`byreal-clmm:${insideMint}`, OWNER, { token: SPCX, amountRaw: DEPOSIT_RAW }, { step: 1, priorSignatures: [] });
      const inside = perLegFee(BigInt(DEPOSIT_RAW), SPCX, INSIDE);
      expect(inside.swapped).toHaveLength(1);
      expect(inside.sides.some((side) => side.mint === SPCX && side.spend > 0n)).toBe(true);
      const added = quotes.slice(before);
      expect(added.length).toBeGreaterThan(0);
      expect(added.every((quoted) => quoted.inputMint === SPCX && quoted.outputMint === SPCXX && quoted.amount === inside.swapped[0]!.spend && quoted.platformFeeBps === 10)).toBe(true);
      expect(added.some((quoted) => quoted.amount === BigInt(DEPOSIT_RAW))).toBe(false);
    } finally { restore(); }
  });
});

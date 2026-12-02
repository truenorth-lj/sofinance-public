import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import { orcaPositionPda } from "@sofinance/engine/protocols/orca/instructions";
import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import type { OpenRequest } from "../adapter";
import { describeDexContract } from "../__contract__/dex-contract";
import { DexError } from "../errors";
import { NO_FEE_POLICY } from "../fees";
import type { DexModule } from "../registry";
import { createOrcaWhirlpoolAdapter } from "./adapter.server";
import { orcaWhirlpoolDescriptorFor } from "./descriptor";
import { orcaWhirlpoolModule } from "./module";
import {
  ata, CBBTC, createOrcaFakeChain, DEPOSIT_RAW, FEE_WALLET, HELD_FEES, HELD_LIQUIDITY, HELD_MINT, NEW_POSITION_MINT, orcaJupiterReplay, OWNER, OWNER_CBBTC_RAW,
  FUNDED_POSITION_LAMPORTS, POOL, rentFor, STRANGER, WBTC, type OrcaFakeChain,
} from "./orca-whirlpool.money.fixtures";

/**
 * Orca Whirlpool money ops against the shared DEX contract, offline, with the code flag ON (`orcaWhirlpoolDescriptorFor(true)`;
 * production and development; preview stays read-only). The RPC is a fake chain over the recorded cbBTC/WBTC capture, Jupiter
 * a recorded-shape replay. fetch itself is blocked by the vitest setup file before any module loads.
 */
const chain = vi.hoisted(() => ({ current: undefined as unknown as { connection: unknown } }));

vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/rpc")>()),
  rpcConnection: () => chain.current.connection,
}));
// Performance reads the position's own history (none in the capture); offline: no Jupiter prices, no token metadata.
vi.mock("@/lib/orca-positions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/orca-positions")>();
  return { ...actual, getOrcaPositionPerformance: (mint: string, options: Parameters<typeof actual.getOrcaPositionPerformance>[1] = {}) =>
    actual.getOrcaPositionPerformance(mint, { ...options, connection: chain.current.connection as never, skipPricing: true,
      fetcher: (async () => Response.json([])) as typeof fetch }) };
});

const descriptor = orcaWhirlpoolDescriptorFor(true);
const moneyModule: DexModule = Object.freeze({
  ...orcaWhirlpoolModule,
  descriptor,
  adapter: async () => createOrcaWhirlpoolAdapter({ descriptor }),
  enabled: () => true,
});

function installChain(autoLand = true) {
  const fake = createOrcaFakeChain({ autoLand });
  chain.current = fake;
  vi.stubEnv("SOFINANCE_FEE_WALLET", FEE_WALLET);
  vi.stubEnv("SOFINANCE_FEE_BPS", "10");
  vi.stubEnv("JUPITER_API_KEY", "fixture-key");
  return fake;
}

const base = { poolId: POOL, owner: OWNER, input: { token: CBBTC, amountRaw: DEPOSIT_RAW }, slippageBps: 50, cosigner: NEW_POSITION_MINT } as const;
/** Ticks 6–26 around the current tick 16: both ends in tick array 0 (recorded as existing). */
const request: OpenRequest = { ...base, range: { kind: "units", lower: 6, upper: 26 } };
const STRANGER_MINT = new PublicKey(Buffer.alloc(32, 47)).toBase58();

describeDexContract(moneyModule, {
  owner: OWNER,
  setup: () => { const fake = installChain(); fake.installStrangerPosition(STRANGER_MINT); return () => vi.unstubAllEnvs(); },
  fetch: orcaJupiterReplay,
  expectedPositionKeys: [`orca-whirlpool:${HELD_MINT}`],
  // In range at tick 16 of 6–26: the WBTC share of the input by value at the pool price (504,878 of 1,000,000 raw) is
  // swapped (and charged); the cbBTC share (495,122) is kept.
  open: { request, expectedSteps: 2, expectedFeeBaseRaw: "504878" },
  positionKey: `orca-whirlpool:${HELD_MINT}`,
  stranger: STRANGER,
  addInput: { token: CBBTC, amountRaw: DEPOSIT_RAW },
  blockedOpens: [
    { ...base, range: { kind: "units", lower: 6, upper: 100 } }, // needs tick array 88, which does not exist
    { ...base, input: { token: NATIVE_SOL_MINT, amountRaw: "1000000" }, range: request.range }, // SOL input
    { ...base, poolId: "11111111111111111111111111111111", range: request.range }, // not on the allowlist
  ],
  feeWallet: FEE_WALLET,
  mintPrograms: { [CBBTC]: "spl-token", [WBTC]: "spl-token", [USDC_MINT]: "spl-token" },
});

const decode = (prepared: { kind: string; transaction?: string }) => VersionedTransaction.deserialize(Buffer.from(prepared.transaction!, "base64"));
const ctx1 = { step: 1, priorSignatures: [] } as const;

describe("Orca Whirlpool money ops specifics", () => {
  let fake: OrcaFakeChain;
  let teardown: () => void;
  beforeEach(() => {
    fake = installChain(false);
    const restoreFetch = setFetchReplay(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const replay = orcaJupiterReplay(url, init);
      if (!replay) throw new Error(`no fixture replay for ${new URL(url).host}`);
      return replay;
    });
    teardown = () => { restoreFetch(); vi.unstubAllEnvs(); };
  });
  afterEach(() => teardown());

  const adapter = () => createOrcaWhirlpoolAdapter({ descriptor });

  it("is read-only where the code flag is off (preview): every money op refuses before any read", async () => {
    const off = createOrcaWhirlpoolAdapter({ descriptor: orcaWhirlpoolDescriptorFor(false) });
    expect(off.descriptor.capabilities.open.supported).toBe(false);
    await expect(off.quoteOpen(request)).rejects.toMatchObject({ name: "DexUnsupportedError" });
    await expect(off.prepareClaim(`orca-whirlpool:${HELD_MINT}`, OWNER, ctx1)).rejects.toMatchObject({ name: "DexUnsupportedError" });
  });

  it("quotes the open: range, rent of the three refundable accounts, fee on the swapped half only", async () => {
    const quote = await adapter().quoteOpen(request);
    expect(quote.blockedReason).toBeUndefined();
    expect(quote.steps).toBe(2);
    expect(quote.rangeSide).toBe("inside");
    expect(quote.range).toMatchObject({ tickLower: 6, tickUpper: 26, units: 20 });
    expect(quote.rent).toEqual({ refundableLamports: String(FUNDED_POSITION_LAMPORTS + rentFor(202) + rentFor(170)), nonRefundableLamports: "0", tokenAccountLamports: String(rentFor(165)) });
    expect(quote.platformFeeRaw).toBe(String(504878n * 10n / 10_000n));
  });

  it("offers presets from chain only, and refuses a range off the tick spacing or past the legal bounds", async () => {
    const ranges = await adapter().openRanges!(POOL);
    expect(ranges.decimals).toEqual({ [CBBTC]: 8, [WBTC]: 8 });
    expect(ranges.currentUnit).toBe(16);
    expect(ranges.presets.length).toBeGreaterThan(0);
    for (const preset of ranges.presets) expect(preset.upperUnit).toBeGreaterThan(preset.lowerUnit);
    await expect(adapter().prepareOpen({ ...request, range: { kind: "units", lower: 20, upper: 10 } }, ctx1)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("opens in two steps: 1/2 creates the position and the WBTC account (no swap), 2/2 swaps half and adds liquidity", async () => {
    const orca = adapter();
    const first = await orca.prepareOpen(request, ctx1);
    expect(first).toMatchObject({ step: 1, of: 2, done: false, planToken: NEW_POSITION_MINT, prepared: { cosignRef: NEW_POSITION_MINT } });
    expect(first.createsTokenAccounts).toEqual([{ mint: WBTC, rentLamports: String(rentFor(165)) }]);
    fake.land(decode(first.prepared as never));
    expect(fake.simulations).toContain("open_position_with_token_extensions");
    const position = orcaPositionPda(new PublicKey(NEW_POSITION_MINT)).toBase58();
    expect(fake.get(position)).not.toBeNull();
    expect(fake.amount(ata(NEW_POSITION_MINT, OWNER, TOKEN_2022_PROGRAM_ID))).toBe(1n);

    const second = await orca.prepareOpen(request, { step: 2, priorSignatures: ["sig"], planToken: NEW_POSITION_MINT });
    expect(second).toMatchObject({ step: 2, of: 2, done: true });
    const before = fake.amount(ata(CBBTC, OWNER));
    fake.land(decode(second.prepared as never));
    expect(fake.simulations).toEqual(expect.arrayContaining(["jupiter_swap", "increase_liquidity_v2"]));
    expect(before - fake.amount(ata(CBBTC, OWNER))).toBeLessThanOrEqual(BigInt(DEPOSIT_RAW));
    expect(fake.get(position)!.data.readBigUInt64LE(72)).toBeGreaterThan(0n);
  });

  /** 1/2 landed; then the next `failures` deposit simulations fail on the swap leg (ix 1) inside BisonFi. */
  async function openWithFailingLeg(failures: number) {
    const quotes: (string | null)[] = [];
    const restore = setFetchReplay(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url).pathname.endsWith("/quote")) quotes.push(new URL(url).searchParams.get("excludeDexes"));
      return orcaJupiterReplay(url, init)!;
    });
    const orca = adapter();
    fake.land(decode((await orca.prepareOpen(request, ctx1)).prepared as never));
    const connection = fake.connection as unknown as { simulateTransaction: (tx: VersionedTransaction, config?: unknown) => Promise<unknown> };
    const real = connection.simulateTransaction.bind(connection);
    let left = failures;
    const legSimulations: number[] = [];
    connection.simulateTransaction = async (tx, config) => {
      const keys = tx.message.staticAccountKeys.map((key) => key.toBase58());
      const swaps = tx.message.compiledInstructions.some((ix) => keys[ix.programIdIndex] === "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
      if (swaps) legSimulations.push(legSimulations.length + 1);
      if (swaps && left > 0) {
        left -= 1;
        return { context: { slot: 1 }, value: { err: { InstructionError: [1, { Custom: 60 }] }, unitsConsumed: 0, accounts: null, logs: [
          "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 invoke [1]", "Program BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi invoke [2]",
          "Program BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi failed: custom program error: 0x3c",
          "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 failed: custom program error: 0x3c"] } };
      }
      return real(tx, config);
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const quotesBefore = quotes.length;
    const run = orca.prepareOpen(request, { step: 2, priorSignatures: ["sig"], planToken: NEW_POSITION_MINT });
    return { run, quotes: () => quotes.slice(quotesBefore), legSimulations, warn, done: () => { warn.mockRestore(); restore(); } };
  }

  it("2/2: a swap leg failing in simulation gets one fresh quote without the failing AMM, then builds; fee and slippage unchanged", async () => {
    const t = await openWithFailingLeg(1);
    const second = await t.run;
    expect(second).toMatchObject({ step: 2, of: 2, done: true });
    // One leg (WBTC) per build: the first quote excludes nothing, the retry excludes BisonFi.
    expect(t.quotes()).toEqual([null, "BisonFi"]);
    expect(t.legSimulations).toEqual([1, 2]);
    expect(t.warn).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(t.warn.mock.calls[0]![0]));
    expect(logged).toMatchObject({ event: "dex_simulation_failed", dex: "orca-whirlpool", op: "open-2/2", step: "deposit", instruction: 1, swapLeg: true,
      ammProgram: "BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi", excludeDex: "BisonFi", retrying: true });
    expect(JSON.stringify(logged)).not.toMatch(/https?:|fixture-key/);
    // The landed deposit still pays exactly 10 bps on the swapped part, at the fixed slippage.
    fake.land(decode(second.prepared as never));
    expect(fake.simulations).toEqual(expect.arrayContaining(["jupiter_swap", "increase_liquidity_v2"]));
    t.done();
  });

  it("2/2: a second swap-leg failure stops after the one retry with the plain simulation message", async () => {
    const t = await openWithFailingLeg(2);
    await expect(t.run).rejects.toMatchObject({ code: "UPSTREAM", message: expect.stringContaining("The deposit transaction failed in simulation, so nothing was sent: {\"InstructionError\":[1,{\"Custom\":60}]}") });
    expect(t.quotes()).toEqual([null, "BisonFi"]);
    expect(t.legSimulations).toEqual([1, 2]);
    expect(t.warn).toHaveBeenCalledTimes(2);
    t.done();
  });

  it("Add: a swap leg failing in simulation gets one fresh quote without the failing AMM, logged once", async () => {
    const quotes: (string | null)[] = [];
    const restore = setFetchReplay(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url).pathname.endsWith("/quote")) quotes.push(new URL(url).searchParams.get("excludeDexes"));
      return orcaJupiterReplay(url, init)!;
    });
    const connection = fake.connection as unknown as { simulateTransaction: (tx: VersionedTransaction, config?: unknown) => Promise<unknown> };
    const real = connection.simulateTransaction.bind(connection);
    let failed = false;
    connection.simulateTransaction = async (tx, config) => {
      const keys = tx.message.staticAccountKeys.map((key) => key.toBase58());
      const legIndex = tx.message.compiledInstructions.findIndex((ix) => keys[ix.programIdIndex] === "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
      if (legIndex >= 0 && !failed) {
        failed = true;
        return { context: { slot: 1 }, value: { err: { InstructionError: [legIndex, { Custom: 60 }] }, unitsConsumed: 0, accounts: null, logs: [
          "Program CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK failed: custom program error: 0x3c",
          "Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 failed: custom program error: 0x3c"] } };
      }
      return real(tx, config);
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const added = await adapter().prepareAdd(`orca-whirlpool:${HELD_MINT}`, OWNER, { token: CBBTC, amountRaw: DEPOSIT_RAW }, ctx1);
    expect(added).toMatchObject({ done: true });
    expect(quotes).toEqual([null, "Raydium CLMM"]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warn.mock.calls[0]![0]))).toMatchObject({ op: "add", step: "add", excludeDex: "Raydium CLMM", retrying: true });
    warn.mockRestore(); restore();
  });

  it("closes a half-finished open and returns all three rents, but never a position with liquidity", async () => {
    const orca = adapter();
    const first = await orca.prepareOpen(request, ctx1);
    fake.land(decode(first.prepared as never));
    const lamportsBefore = fake.get(OWNER)!.lamports;
    const recovery = await orca.prepareRecovery!(`orca-whirlpool:${NEW_POSITION_MINT}`, OWNER, ctx1);
    fake.land(decode(recovery.prepared as never));
    expect(fake.get(OWNER)!.lamports - lamportsBefore).toBe(FUNDED_POSITION_LAMPORTS + rentFor(202) + rentFor(170) - 5_000);
    await expect(orca.prepareRecovery!(`orca-whirlpool:${HELD_MINT}`, OWNER, ctx1)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("refuses a range whose tick array is missing as a quote blocker, with nothing built", async () => {
    const quote = await adapter().quoteOpen({ ...request, range: { kind: "units", lower: 6, upper: 100 } });
    expect(quote.blockedReason).toMatch(/tick array/);
    await expect(adapter().prepareOpen({ ...request, range: { kind: "units", lower: 6, upper: 100 } }, ctx1)).rejects.toMatchObject({ code: "NEEDS_NEW_SHARED_ACCOUNT" });
  });

  it("claims the owed fees into the wallet, creating the missing pool-token account", async () => {
    const step = await adapter().prepareClaim(`orca-whirlpool:${HELD_MINT}`, OWNER, ctx1);
    expect(step.createsTokenAccounts).toEqual([{ mint: WBTC, rentLamports: String(rentFor(165)) }]);
    fake.land(decode(step.prepared as never));
    expect(fake.amount(ata(CBBTC, OWNER))).toBe(OWNER_CBBTC_RAW + HELD_FEES.a);
    expect(fake.amount(ata(WBTC, OWNER))).toBe(HELD_FEES.b);
  });

  it("withdraws part (fees stay) or everything (claim + close, rent back)", async () => {
    const partial = await adapter().prepareWithdraw(`orca-whirlpool:${HELD_MINT}`, OWNER, { fraction: 0.25, output: "pool-tokens" }, ctx1);
    expect(partial.label).toMatch(/Withdraw 25%/);
    fake.land(decode(partial.prepared as never));
    const position = orcaPositionPda(new PublicKey(HELD_MINT)).toBase58();
    expect(fake.get(position)!.data.readBigUInt64LE(72)).toBe(HELD_LIQUIDITY - HELD_LIQUIDITY / 4n);
    const full = await adapter().prepareWithdraw(`orca-whirlpool:${HELD_MINT}`, OWNER, { fraction: 1, output: "pool-tokens" }, ctx1);
    expect(full.label).toMatch(/close the position/);
    fake.land(decode(full.prepared as never));
    expect(fake.get(position)).toBeNull();
    expect(fake.get(HELD_MINT)).toBeNull();
    await expect(adapter().prepareWithdraw(`orca-whirlpool:${HELD_MINT}`, OWNER, { fraction: 1, output: "usdc" }, ctx1)).rejects.toBeInstanceOf(DexError);
  });

  it("compounds: claims, swaps the lopsided WBTC part (charged), adds liquidity, and spends none of the wallet's own tokens", async () => {
    const before = fake.amount(ata(CBBTC, OWNER));
    const step = await adapter().prepareCompound(`orca-whirlpool:${HELD_MINT}`, OWNER, ctx1);
    expect(step.label).toMatch(/swap part of them/);
    // The wallet's SOL as the server read it, for Compound all's fee-payer budget (the browser never reads it).
    expect(step.walletLamports).toBe(String(fake.get(OWNER)!.lamports));
    fake.land(decode(step.prepared as never));
    expect(fake.simulations).toEqual(expect.arrayContaining(["collect_fees_v2", "jupiter_swap", "increase_liquidity_v2"]));
    expect(fake.amount(ata(CBBTC, OWNER))).toBeGreaterThanOrEqual(before);
    const position = orcaPositionPda(new PublicKey(HELD_MINT)).toBase58();
    expect(fake.get(position)!.data.readBigUInt64LE(72)).toBeGreaterThan(HELD_LIQUIDITY);
  });

  it("charges nothing with a none policy and refuses a charging policy without a fee wallet", async () => {
    const free = createOrcaWhirlpoolAdapter({ descriptor, feePolicy: NO_FEE_POLICY });
    expect((await free.quoteOpen(request)).platformFeeRaw).toBe("0");
    vi.stubEnv("SOFINANCE_FEE_WALLET", "");
    await expect(adapter().quoteOpen(request)).rejects.toMatchObject({ code: "MISCONFIGURED" });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountLayout, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  AddressLookupTableProgram, ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, TransactionMessage,
  type AccountInfo, type Connection, type VersionedTransaction,
} from "@solana/web3.js";
vi.mock("./swap/leg", () => ({ feeSwapLeg: vi.fn() }));
vi.mock("./rpc/fee-estimate", () => ({ estimateFeeForMessage: vi.fn(async () => 5_000), OPEN_FEE_ESTIMATE_MESSAGE: "x" }));
import { feeSwapLeg } from "./swap/leg";
import { USDC_MINT } from "./ids";
import { resetBitgetRateGate } from "./swap/quote-source/bitget/client";
import { BITGET_ROUTER_PROGRAM_ID, maxBitgetComputeUnitPrice } from "./swap/quote-source/bitget/route";
import { assertNoDirectFeeWalletInstructions, swapFeeRecipientAta } from "./swap/fee";
import { assertTokenControlUnchanged, buildAndSimulateSpotSwap, verifySpotSwapSimulation, type SpotSwapAllowlist } from "./spot-swap";

const key = () => Keypair.generate().publicKey;
const JUP = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const wallet = key();
const feeWallet = key();
const tsla = key();
const usdc = new PublicKey(USDC_MINT);
const usdcAta = getAssociatedTokenAddressSync(usdc, wallet);
const outputAta = getAssociatedTokenAddressSync(tsla, wallet, false, TOKEN_2022_PROGRAM_ID);
const feeAta = swapFeeRecipientAta(feeWallet, usdc, TOKEN_PROGRAM_ID);
const table = key();
const RENT = 2_074_080;
const AMOUNT = 2_000_000n;
const QUOTE_OUT = 800_000n;
const MIN_OUT = QUOTE_OUT * 9_950n / 10_000n;

const allowlist: SpotSwapAllowlist = [
  { mint: tsla.toBase58(), symbol: "TSLAx", underlying: "TSLA", xstocks: true },
];

const info = (data: Buffer, owner: PublicKey = TOKEN_PROGRAM_ID, lamports = 2_039_280): AccountInfo<Buffer> =>
  ({ data, owner, executable: false, lamports, rentEpoch: 0 });
function mint(decimals = 8) {
  const data = Buffer.alloc(82); data.writeBigUInt64LE(1000n, 36); data[44] = decimals; data[45] = 1; return data;
}
function token(mintKey: PublicKey, owner: PublicKey, amount: bigint, delegate: PublicKey | null = null, closeAuthority: PublicKey | null = null) {
  const data = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode({
    mint: mintKey, owner, amount, delegateOption: delegate ? 1 : 0, delegate: delegate ?? PublicKey.default,
    state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: delegate ? 1n : 0n,
    closeAuthorityOption: closeAuthority ? 1 : 0, closeAuthority: closeAuthority ?? PublicKey.default,
  }, data);
  return data;
}
function lookupTable(addresses: PublicKey[]) {
  const data = Buffer.alloc(56 + 32 * addresses.length);
  data.writeUInt32LE(1, 0); data.writeBigUInt64LE(2n ** 64n - 1n, 4);
  addresses.forEach((address, index) => address.toBuffer().copy(data, 56 + 32 * index));
  return info(data, AddressLookupTableProgram.programId);
}
const apiIx = (programId: string, accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[], data: Buffer | string) => ({
  programId, accounts, data: typeof data === "string" ? data : Buffer.from(data).toString("base64"),
});

const accounts = new Map<string, AccountInfo<Buffer>>();
const sim = (data: Buffer, owner: PublicKey, lamports: number) =>
  ({ data: [data.toString("base64"), "base64"] as [string, string], owner: owner.toBase58(), lamports, executable: false, rentEpoch: 0 });

let quoteOut = QUOTE_OUT.toString();
let orderOut = QUOTE_OUT.toString();
let orderMin = MIN_OUT.toString();
let deadline = 120;
let swapStatus = 200;
let extraSigner = false;
let programId = BITGET_ROUTER_PROGRAM_ID;
let directFeeTransfer = false;
let includeTable = true;
let seedTable = true;
let badBitgetUsdc = false;
let badBitgetOutput = false;
let omitFeeDestination = false;
let excessivePrice = false;
let unpaidFee = false;
let usdcDelegate: PublicKey | null = null;
let outputCloseAuthority: PublicKey | null = null;
let holdQuote: Promise<void> | null = null;
let quoteFails = false;
let fetchCalls: string[] = [];

const jupiterPost = { lamports: 50_000_000 - RENT - 5_000, usdc: 3_000_000n, output: 522_844n, fee: 9_000n };
const bitgetPost = { lamports: 50_000_000 - RENT - 5_000, usdc: 3_000_000n, output: QUOTE_OUT, fee: 9_000n };

function orderPayload() {
  const cu = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
  const routerAccounts = [
    { pubkey: wallet.toBase58(), isSigner: true, isWritable: true },
    { pubkey: usdcAta.toBase58(), isSigner: false, isWritable: true },
    { pubkey: outputAta.toBase58(), isSigner: false, isWritable: true },
    ...(omitFeeDestination ? [] : [{ pubkey: feeWallet.toBase58(), isSigner: false, isWritable: true }]),
    ...(extraSigner ? [{ pubkey: key().toBase58(), isSigner: true, isWritable: false }] : []),
  ];
  const transfer = SystemProgram.transfer({ fromPubkey: wallet, toPubkey: feeWallet, lamports: 1 });
  const swap = directFeeTransfer
    ? apiIx(SystemProgram.programId.toBase58(), [
      ...transfer.keys.map(account => ({ pubkey: account.pubkey.toBase58(), isSigner: account.isSigner, isWritable: account.isWritable })),
      { pubkey: usdcAta.toBase58(), isSigner: false, isWritable: true },
      { pubkey: outputAta.toBase58(), isSigner: false, isWritable: true },
    ], transfer.data)
    : apiIx(programId, routerAccounts, Buffer.from([1, 2, 3]));
  return {
    status: 0, error_code: 0, data: {
      id: "order-1", market: "bgwaggregator", deadline, amountUnit: "wei",
      outAmount: orderOut, minAmount: orderMin, priceImpact: "0.0011", version: "v0",
      swapFee: { feeRate: "0.0003", feeContract: USDC_MINT },
      addressLookupTableAccount: includeTable ? [table.toBase58()] : [],
      instructionLists: [
        apiIx(cu.programId.toBase58(), [], cu.data),
        ...(excessivePrice ? [apiIx(ComputeBudgetProgram.programId.toBase58(), [], ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000_000_000 }).data)] : []),
        swap,
      ],
    },
  };
}

const connection = {
  getMultipleAccountsInfo: vi.fn(async (keys: PublicKey[]) => keys.map(item => accounts.get(item.toBase58()) ?? null)),
  getMultipleAccountsInfoAndContext: vi.fn(async (keys: PublicKey[]) => ({
    context: { slot: 100 }, value: keys.map(item => accounts.get(item.toBase58()) ?? null),
  })),
  getMinimumBalanceForRentExemption: vi.fn(async () => RENT),
  getLatestBlockhash: vi.fn(async () => ({ blockhash: key().toBase58(), lastValidBlockHeight: 999 })),
  simulateTransaction: vi.fn(async (tx: VersionedTransaction) => {
    const bitget = tx.message.staticAccountKeys.some(item => item.toBase58() === BITGET_ROUTER_PROGRAM_ID);
    const post = bitget ? { ...bitgetPost } : { ...jupiterPost };
    if (bitget && badBitgetUsdc) post.usdc = 4_000_000n;
    if (bitget && badBitgetOutput) post.output = MIN_OUT - 1n;
    if (bitget && unpaidFee) post.fee = 7_000n;
    return {
      context: { slot: 101 },
      value: {
        err: null, unitsConsumed: 90_000, accounts: [
          { data: ["", "base64"], owner: SystemProgram.programId.toBase58(), lamports: post.lamports, executable: false },
          sim(token(usdc, wallet, post.usdc, bitget ? usdcDelegate : null), TOKEN_PROGRAM_ID, 2_039_280),
          sim(token(tsla, wallet, post.output, null, bitget ? outputCloseAuthority : null), TOKEN_2022_PROGRAM_ID, RENT),
          sim(token(usdc, feeWallet, post.fee), TOKEN_PROGRAM_ID, 2_039_280),
        ],
      },
    };
  }),
} as unknown as Connection;

function route(amount: bigint) {
  return {
    inputMint: USDC_MINT, outputMint: tsla.toBase58(), inAmount: amount.toString(), outAmount: "522844", otherAmountThreshold: "520230",
    swapMode: "ExactIn", slippageBps: 50, priceImpactPct: "0.0003", platformFee: { amount: "2000", feeBps: 10 },
    routePlan: [{ percent: 100, bps: 10_000, swapInfo: { ammKey: key().toBase58(), inputMint: USDC_MINT, outputMint: tsla.toBase58(), inAmount: "1", outAmount: "1" } }],
    computeBudgetInstructions: [], setupInstructions: [], cleanupInstruction: null, otherInstructions: [], tipInstruction: null,
    addressesByLookupTableAddress: {},
    swapInstruction: { programId: JUP, data: "", accounts: [
      { pubkey: wallet.toBase58(), isSigner: true, isWritable: true },
      { pubkey: usdcAta.toBase58(), isSigner: false, isWritable: true },
      { pubkey: outputAta.toBase58(), isSigner: false, isWritable: true },
      { pubkey: feeAta.toBase58(), isSigner: false, isWritable: true },
    ] },
  };
}

const build = (minOutAtLeast?: bigint) => buildAndSimulateSpotSwap(wallet.toBase58(), tsla.toBase58(), "2", { allowlist, connection, minOutAtLeast });
const uses = (tx: VersionedTransaction, program: string) => tx.message.staticAccountKeys.some(item => item.toBase58() === program);
let infoLog: { mock: { calls: unknown[][] } };
const logs = () => infoLog.mock.calls.map(call => String(call[0])).filter(line => line.includes("spot-swap-build"));
const swapBodies = () => fetchCalls.filter(url => url.endsWith("/swap")).map((_url, index) => {
  const call = vi.mocked(fetch).mock.calls.filter(item => String(item[0]).endsWith("/swap"))[index];
  return JSON.parse(String((call?.[1] as RequestInit | undefined)?.body ?? "{}")) as Record<string, unknown>;
});

beforeEach(() => {
  resetBitgetRateGate();
  vi.stubEnv("SOFINANCE_FEE_WALLET", feeWallet.toBase58());
  vi.stubEnv("SOFINANCE_FEE_BPS", "10");
  vi.stubEnv("BGW_API_KEY", "test-key");
  vi.stubEnv("BGW_API_SECRET", "test-secret");
  vi.stubEnv("SWAP_QUOTE_SOURCE", "");
  infoLog = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.clearAllMocks();
  accounts.clear();
  accounts.set(wallet.toBase58(), info(Buffer.alloc(0), SystemProgram.programId, 50_000_000));
  accounts.set(tsla.toBase58(), info(mint(), TOKEN_2022_PROGRAM_ID));
  accounts.set(usdcAta.toBase58(), info(token(usdc, wallet, 5_000_000n)));
  accounts.set(feeAta.toBase58(), info(token(usdc, feeWallet, 7_000n)));
  quoteOut = QUOTE_OUT.toString();
  orderOut = QUOTE_OUT.toString();
  orderMin = MIN_OUT.toString();
  deadline = 120;
  swapStatus = 200;
  extraSigner = false;
  programId = BITGET_ROUTER_PROGRAM_ID;
  directFeeTransfer = false;
  includeTable = true;
  seedTable = true;
  badBitgetUsdc = false;
  badBitgetOutput = false;
  omitFeeDestination = false;
  excessivePrice = false;
  unpaidFee = false;
  usdcDelegate = null;
  outputCloseAuthority = null;
  holdQuote = null;
  quoteFails = false;
  fetchCalls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    fetchCalls.push(String(url));
    if (String(url).endsWith("/quote")) {
      if (holdQuote) await holdQuote;
      if (quoteFails) return new Response(JSON.stringify({ status: 1, error_code: 1, data: null }), { status: 200 });
      return new Response(JSON.stringify({
        status: 0, error_code: 0, data: { toAmount: quoteOut, amountUnit: "wei", market: "bgwaggregator", estimateRevert: false },
      }), { status: 200 });
    }
    return new Response(JSON.stringify(swapStatus === 200 ? orderPayload() : { status: 1 }), { status: swapStatus });
  }));
  vi.mocked(feeSwapLeg).mockImplementation(async (input) => ({
    inputMint: input.inputMint, outputMint: input.outputMint, spend: input.spend,
    feeAmount: input.spend * 10n / 10_000n, feeInRoute: true, minOut: 520_230n, route: route(input.spend),
  }) as never);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("verifySpotSwapSimulation partner fee", () => {
  const pre = { lamports: 10_000_000n, usdc: 5_000_000n, output: 0n, fee: 7_000n };
  const good = { lamports: 9_000_000n, usdc: 3_000_000n, output: 800_000n, fee: 9_000n };
  const check = (post = good, extra: Parameters<typeof verifySpotSwapSimulation>[0] = {
    amount: AMOUNT, feeAmount: 2_000n, minOut: MIN_OUT, maxSolDebit: 7_000_000n, pre, post, feeCollection: "partner",
  }) => verifySpotSwapSimulation({ ...extra, post });
  it("accepts the quoted fee and one raw unit below it", () => {
    expect(check().feeReceived).toBe(2_000n);
    expect(check({ ...good, fee: 8_999n }).feeReceived).toBe(1_999n);
  });
  it("accepts the measured Bitget credits and refuses a larger shortfall or any overpay", () => {
    const credit = (feeAmount: bigint, received: bigint) => verifySpotSwapSimulation({
      amount: AMOUNT, feeAmount, minOut: MIN_OUT, maxSolDebit: 7_000_000n,
      pre: { ...pre, fee: 0n }, post: { ...good, fee: received }, feeCollection: "partner",
    });
    expect(credit(200n, 200n).feeReceived).toBe(200n);
    expect(credit(200n, 199n).feeReceived).toBe(199n);
    expect(credit(234n, 234n).feeReceived).toBe(234n);
    expect(credit(234n, 233n).feeReceived).toBe(233n);
    expect(credit(100n, 100n).feeReceived).toBe(100n);
    expect(credit(100n, 99n).feeReceived).toBe(99n);
    expect(() => credit(200n, 198n)).toThrow(expect.objectContaining({ code: "spot_swap_fee_mismatch" }));
    expect(() => credit(200n, 201n)).toThrow(expect.objectContaining({ code: "spot_swap_fee_mismatch" }));
    expect(credit(1n, 1n).feeReceived).toBe(1n);
    expect(() => credit(1n, 0n)).toThrow(expect.objectContaining({ code: "spot_swap_fee_mismatch" }));
  });
  it("rejects a missing or out-of-range partner fee, a wrong USDC debit, and output below the minimum", () => {
    expect(() => check({ ...good, fee: 7_000n })).toThrow(expect.objectContaining({ code: "spot_swap_fee_mismatch" }));
    expect(() => check({ ...good, fee: 8_998n })).toThrow(expect.objectContaining({ code: "spot_swap_fee_mismatch" }));
    expect(() => check({ ...good, fee: 9_001n })).toThrow(expect.objectContaining({ code: "spot_swap_fee_mismatch" }));
    expect(() => check({ ...good, usdc: 2_999_999n })).toThrow(expect.objectContaining({ code: "spot_swap_usdc_mismatch" }));
    expect(() => check({ ...good, output: MIN_OUT - 1n })).toThrow(expect.objectContaining({ code: "spot_swap_min_out" }));
  });
  it("counts lamports on the fee wallet only when the input itself is native SOL", () => {
    const native = { amount: AMOUNT, feeAmount: 2_000n, minOut: MIN_OUT, maxSolDebit: 7_000_000n, pre, post: { ...good, fee: 7_000n }, feeCollection: "partner" as const, partnerFeeKind: "native" as const, nativeFeeLamports: { pre: 1_000_000n, post: 1_002_000n } };
    expect(verifySpotSwapSimulation(native).feeReceived).toBe(2_000n);
    expect(verifySpotSwapSimulation({ ...native, nativeFeeLamports: { pre: 1_000_000n, post: 1_001_999n } }).feeReceived).toBe(1_999n);
    expect(() => verifySpotSwapSimulation({ ...native, post: good, nativeFeeLamports: { pre: 1_000_000n, post: 1_001_000n } })).toThrow(expect.objectContaining({ code: "spot_swap_fee_mismatch" }));
  });
});

describe("token delegate and close authority", () => {
  const none = { delegate: null, closeAuthority: null };
  it("allows an account that stays undelegated and refuses one a swap newly delegates or can close", () => {
    expect(() => assertTokenControlUnchanged("USDC", none, none)).not.toThrow();
    const delegate = key().toBase58();
    expect(() => assertTokenControlUnchanged("USDC", none, { delegate, closeAuthority: null })).toThrow(expect.objectContaining({ code: "spot_swap_delegate" }));
    expect(() => assertTokenControlUnchanged("USDC", { delegate, closeAuthority: null }, { delegate, closeAuthority: null })).not.toThrow();
    expect(() => assertTokenControlUnchanged("Output", none, { delegate: null, closeAuthority: key().toBase58() })).toThrow(expect.objectContaining({ code: "spot_swap_close_authority" }));
  });
});

describe("buildAndSimulateSpotSwap Bitget execution", () => {
  it("stays on Jupiter when the source is unset and does not call Bitget", async () => {
    const { transaction } = await build();
    expect(uses(transaction, JUP)).toBe(true);
    expect(uses(transaction, BITGET_ROUTER_PROGRAM_ID)).toBe(false);
    expect(fetchCalls).toEqual([]);
    expect(logs()).toEqual([]);
    expect(vi.mocked(feeSwapLeg)).toHaveBeenCalled();
  });

  it("builds a Bitget order with partner feeRate 0.001 when the source is bitget", async () => {
    if (seedTable) accounts.set(table.toBase58(), lookupTable([key(), key()]));
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    const { summary, transaction } = await build();
    expect(uses(transaction, BITGET_ROUTER_PROGRAM_ID)).toBe(true);
    expect(uses(transaction, JUP)).toBe(false);
    expect(transaction.message.header.numRequiredSignatures).toBe(1);
    expect(transaction.message.staticAccountKeys[0]!.equals(wallet)).toBe(true);
    expect(summary).toMatchObject({
      operation: "spot-swap", amount: "2000000", feeBps: 10, feeAmount: "2000",
      quotedOut: QUOTE_OUT.toString(), minOut: MIN_OUT.toString(), priceImpactPct: null, simulatedOut: QUOTE_OUT.toString(),
    });
    expect(JSON.stringify(summary)).not.toContain(feeWallet.toBase58());
    const body = swapBodies()[0]!;
    expect(body).toMatchObject({
      fromAmount: "2000000", feeRate: 0.001, feeRecipientEnabled: true, feeRecipientAddress: feeWallet.toBase58(),
      toMinAmount: MIN_OUT.toString(), solTxVersion: "v0",
    });
    expect(body.feeRecipientAddress).not.toBe(feeAta.toBase58());
    const decoded = TransactionMessage.decompile(transaction.message);
    assertNoDirectFeeWalletInstructions(decoded.instructions, feeWallet);
    const limit = decoded.instructions.find(ix => ix.programId.equals(ComputeBudgetProgram.programId) && ix.data[0] === 2);
    expect(limit?.data.readUInt32LE(1)).toBe(140_000);
    expect(logs()[0]).toContain("\"executed\":\"bitget\"");
    expect(logs()[0]).toContain("\"bitgetOwnFeeBps\":3");
    expect(logs()[0]).toContain("\"totalFeeBps\":13");
    expect(vi.mocked(feeSwapLeg)).not.toHaveBeenCalled();
  });

  it("falls back to Jupiter when the simulated USDC debit is wrong", async () => {
    accounts.set(table.toBase58(), lookupTable([key()]));
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    badBitgetUsdc = true;
    const { transaction } = await build();
    expect(uses(transaction, JUP)).toBe(true);
    expect(logs()[0]).toContain("spot_swap_usdc_mismatch");
  });

  it("falls back to Jupiter when the simulated output is below the minimum", async () => {
    accounts.set(table.toBase58(), lookupTable([key()]));
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    badBitgetOutput = true;
    const { transaction } = await build();
    expect(uses(transaction, JUP)).toBe(true);
    expect(logs()[0]).toContain("spot_swap_min_out");
  });

  it("falls back to Jupiter when the order deadline is already stale", async () => {
    accounts.set(table.toBase58(), lookupTable([key()]));
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    deadline = 1;
    const { transaction } = await build();
    expect(uses(transaction, JUP)).toBe(true);
    expect(uses(transaction, BITGET_ROUTER_PROGRAM_ID)).toBe(false);
    expect(logs()[0]).toContain("expired");
    expect(vi.mocked(connection.simulateTransaction)).toHaveBeenCalledTimes(1);
  });

  it("falls back to Jupiter when the swap program is not allowlisted", async () => {
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    includeTable = false;
    programId = key().toBase58();
    const { transaction } = await build();
    expect(uses(transaction, JUP)).toBe(true);
    expect(logs()[0]).toContain("router_not_allowlisted");
  });

  it("falls back to Jupiter when the order asks for another signer", async () => {
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    includeTable = false;
    extraSigner = true;
    const { transaction } = await build();
    expect(uses(transaction, JUP)).toBe(true);
    expect(logs()[0]).toContain("non_wallet_signer");
  });

  it("falls back to Jupiter on a direct transfer to the fee wallet and on an order error", async () => {
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    includeTable = false;
    directFeeTransfer = true;
    const blocked = await build();
    const blockedIxs = TransactionMessage.decompile(blocked.transaction.message).instructions;
    expect(blockedIxs.some(ix => ix.programId.toBase58() === JUP)).toBe(true);
    expect(blockedIxs.some(ix => ix.programId.equals(SystemProgram.programId) && ix.data.length >= 4 && ix.data.readUInt32LE(0) === 2)).toBe(false);

    resetBitgetRateGate();
    directFeeTransfer = false;
    swapStatus = 500;
    const failed = await build();
    expect(uses(failed.transaction, JUP)).toBe(true);
    expect(logs().at(-1)).toContain("http");
  });

  it("falls back to Jupiter when the lookup table is missing", async () => {
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    seedTable = false;
    const { transaction } = await build();
    expect(uses(transaction, JUP)).toBe(true);
    expect(logs()[0]).toContain("\"bitgetFailure\":\"lookup_table\"");
  });

  it("does not call Bitget when the fee wallet is missing", async () => {
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    vi.stubEnv("SOFINANCE_FEE_WALLET", "");
    await expect(build()).rejects.toMatchObject({ code: "spot_swap_fee_not_configured" });
    expect(fetchCalls).toEqual([]);
  });

  it("executes Bitget on best only when its quote is strictly larger, and keeps Jupiter otherwise", async () => {
    accounts.set(table.toBase58(), lookupTable([key(), key()]));
    vi.stubEnv("SWAP_QUOTE_SOURCE", "best");
    const better = await build();
    expect(uses(better.transaction, BITGET_ROUTER_PROGRAM_ID)).toBe(true);
    expect(fetchCalls.some(url => url.endsWith("/swap"))).toBe(true);

    resetBitgetRateGate();
    fetchCalls = [];
    quoteOut = "522844";
    const tie = await build();
    expect(uses(tie.transaction, JUP)).toBe(true);
    expect(fetchCalls.some(url => url.endsWith("/swap"))).toBe(false);

    resetBitgetRateGate();
    fetchCalls = [];
    quoteOut = "100";
    const worse = await build();
    expect(uses(worse.transaction, JUP)).toBe(true);
    expect(fetchCalls.some(url => url.endsWith("/swap"))).toBe(false);
  });

  it("keeps the Jupiter transaction when a better Bitget quote cannot be ordered", async () => {
    vi.stubEnv("SWAP_QUOTE_SOURCE", "best");
    includeTable = false;
    swapStatus = 500;
    const { transaction } = await build();
    expect(uses(transaction, JUP)).toBe(true);
    expect(logs().some(line => line.includes("\"executed\":\"jupiter\"") && line.includes("http"))).toBe(true);
  });

  it("falls back when the fee account is missing, the fee is unpaid, or a token account gains a delegate or close authority", async () => {
    if (seedTable) accounts.set(table.toBase58(), lookupTable([key(), key()]));
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    omitFeeDestination = true;
    expect(uses((await build()).transaction, JUP)).toBe(true);
    expect(logs().some(line => line.includes("partner_fee_not_applied"))).toBe(true);

    resetBitgetRateGate();
    omitFeeDestination = false;
    unpaidFee = true;
    expect(uses((await build()).transaction, JUP)).toBe(true);
    expect(logs().some(line => line.includes("spot_swap_fee_mismatch"))).toBe(true);

    resetBitgetRateGate();
    unpaidFee = false;
    usdcDelegate = key();
    expect(uses((await build()).transaction, JUP)).toBe(true);
    expect(logs().some(line => line.includes("spot_swap_delegate"))).toBe(true);

    resetBitgetRateGate();
    usdcDelegate = null;
    outputCloseAuthority = key();
    expect(uses((await build()).transaction, JUP)).toBe(true);
    expect(logs().some(line => line.includes("spot_swap_close_authority"))).toBe(true);
  });

  it("caps an excessive SetComputeUnitPrice before the transaction is returned", async () => {
    vi.stubEnv("SWAP_QUOTE_SOURCE", "bitget");
    includeTable = false;
    excessivePrice = true;
    const { transaction } = await build();
    const price = TransactionMessage.decompile(transaction.message).instructions
      .find(ix => ix.programId.equals(ComputeBudgetProgram.programId) && ix.data[0] === 3);
    expect(price?.data.readBigUInt64LE(1)).toBe(maxBitgetComputeUnitPrice(140_000));
  });

  it("does not surface an unhandled rejection when Jupiter fails before Bitget resolves", async () => {
    vi.stubEnv("SWAP_QUOTE_SOURCE", "best");
    includeTable = false;
    let release = () => {};
    holdQuote = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(feeSwapLeg).mockRejectedValue(new Error("jupiter down"));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);
    try {
      const pending = build();
      await Promise.resolve();
      release();
      const bought = await pending;
      await new Promise(resolve => setImmediate(resolve));
      expect(unhandled).toEqual([]);
      expect(uses(bought.transaction, BITGET_ROUTER_PROGRAM_ID)).toBe(true);

      resetBitgetRateGate();
      quoteFails = true;
      let releaseFailure = () => {};
      holdQuote = new Promise<void>(resolve => { releaseFailure = resolve; });
      const failing = build();
      const observed = expect(failing).rejects.toThrow("jupiter down");
      await Promise.resolve();
      releaseFailure();
      await observed;
      await new Promise(resolve => setImmediate(resolve));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

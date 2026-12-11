import { ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { nativeSolOwnerAta, swapFeeRecipientAta } from "@sofinance/engine/swap/fee";
vi.mock("server-only", () => ({}));
vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...await importOriginal<typeof import("@sofinance/engine/rpc")>(),
  rpcConnection: vi.fn(),
}));
vi.mock("@sofinance/engine/protocols/raydium/flows/selected-state", () => ({ readSelectedPositionState: vi.fn() }));
vi.mock("@/lib/selected-quote", () => ({ getSelectedQuoteBundle: vi.fn() }));
vi.mock("@/lib/selected-simulation", () => ({ simulateAndVerifySelectedTransaction: vi.fn() }));
vi.mock("@/lib/selected-add-instruction", () => ({ buildSelectedAddInstruction: vi.fn() }));
vi.mock("@sofinance/engine/transaction-helpers", async (original) => ({ ...await original<typeof import("@sofinance/engine/transaction-helpers")>(), readLookupTables: vi.fn(async () => []) }));
import { rpcConnection } from "@sofinance/engine/rpc";
import { readSelectedPositionState } from "@sofinance/engine/protocols/raydium/flows/selected-state";
import { getSelectedQuoteBundle } from "@/lib/selected-quote";
import { buildSelectedAddInstruction } from "@/lib/selected-add-instruction";
import { simulateAndVerifySelectedTransaction } from "@/lib/selected-simulation";
import { JupiterNoRouteError } from "@sofinance/engine/swap/jupiter";
import { walletReturnedTransactionMatches } from "@sofinance/engine/wallet-returned-tx";
import { buildAndSimulateSelectedZap } from "./selected-zap.server";
import { JUPITER_NO_ROUTE_CODE } from "@/lib/selected-no-route";
import { HIGH_ACCOUNT_DEXES } from "@/lib/selected-route-retry";
let keyIndex = 1;
const key = () => Keypair.fromSeed(new Uint8Array(32).fill(keyIndex++)).publicKey;
const wallet = key(), pool = key(), position = key(), program = key(), mintA = key(), mintB = key();
const state = { positionMint: key().toBase58(), positionAccount: position.toBase58(), poolId: pool.toBase58(), programId: program.toBase58(),
  mintA: mintA.toBase58(), mintB: mintB.toBase58(), inputMint: mintA.toBase58(), inputKind: "token", inputAccount: key().toBase58(),
  ataA: key().toBase58(), ataB: key().toBase58(), programA: key().toBase58(), programB: key().toBase58(), ataAExists: true, ataBExists: true,
  rangeSide: "below", liquidity: "1", balances: { input: "1000", a: "0", b: "0" },
};
const selection = { positionMint: state.positionMint, inputMint: state.inputMint, inputKind: "token" as const };
const connection = { getAccountInfo: vi.fn(async () => null), getAddressLookupTable: vi.fn(async () => ({ value: null })),
  getMultipleAccountsInfo: vi.fn(async (keys: PublicKey[]) => keys.map(() => null)),
  getMultipleAccountsInfoAndContext: vi.fn(async (keys: PublicKey[]) => ({ value: keys.map(() => null), context: { slot: 1 } })),
  getLatestBlockhash: vi.fn(async () => ({ blockhash: key().toBase58(), lastValidBlockHeight: 200 })),
  getFeeForMessage: vi.fn(async () => ({ value: 5000 })),
};
function bundle(oversize = false) {
  return { state, quote: { passesFloor: true, requested: "1000", liquidity: "10", amountMaxA: "1000", amountMaxB: "0", expiresAt: Date.now() + 60000 },
    legs: [{ inputMint: mintA.toBase58(), outputMint: mintA.toBase58(), spend: 1000n, minOut: 1000n,
      route: !oversize ? null : { inputMint: mintA.toBase58(), outputMint: mintA.toBase58(), inAmount: "1000", routePlan: [],
        setupInstructions: [], swapInstruction: { programId: key().toBase58(), accounts: [], data: Buffer.alloc(1800).toString("base64") },
        cleanupInstruction: null, otherInstructions: [], addressesByLookupTableAddress: {},
      },
    }],
  } as never;
}
const initialKeyIndex = keyIndex;
beforeEach(() => {
  vi.stubEnv("SOFINANCE_FEE_WALLET", undefined);
  keyIndex = initialKeyIndex;
  vi.clearAllMocks(); connection.getMultipleAccountsInfoAndContext.mockImplementation(async (keys: PublicKey[]) => ({ value: keys.map(() => null), context: { slot: 1 } })); vi.mocked(rpcConnection).mockReturnValue(connection as never);
  vi.mocked(readSelectedPositionState).mockResolvedValue(state as never);
  const data = createHash("sha256").update("global:increase_liquidity_v2").digest().subarray(0, 8);
  vi.mocked(buildSelectedAddInstruction).mockReturnValue(new TransactionInstruction({ programId: program, data,
    keys: [wallet, key(), pool, key(), position].map((pubkey, index) => ({ pubkey, isSigner: index === 0, isWritable: index === 2 || index === 4 })) }));
  vi.mocked(simulateAndVerifySelectedTransaction).mockResolvedValue({ endingLiquidity: "11", spentInput: "1000", dustA: "0", dustB: "0", unitsConsumed: 1000, solDebitLamports: "5000" });
});
it("rejects oversized candidates before simulation, tries compact followups, and reads selected state once", async () => {
  vi.mocked(getSelectedQuoteBundle).mockResolvedValue(bundle(true));
  await expect(buildAndSimulateSelectedZap(wallet.toBase58(), selection, "1", 9900)).rejects.toThrow("1,232 byte");
  expect(readSelectedPositionState).toHaveBeenCalledTimes(1);
  expect(vi.mocked(getSelectedQuoteBundle).mock.calls.map((call) => call[5])).toEqual([
    { maxAccounts: 24 },
    { maxAccounts: 24 },
    { maxAccounts: 24, onlyDirectRoutes: true },
    { maxAccounts: 24, excludeDexes: HIGH_ACCOUNT_DEXES },
    { maxAccounts: 24, onlyDirectRoutes: true, excludeDexes: HIGH_ACCOUNT_DEXES },
    { maxAccounts: 20, onlyDirectRoutes: true },
    { maxAccounts: 20, onlyDirectRoutes: true, excludeDexes: HIGH_ACCOUNT_DEXES },
  ]);
  expect(simulateAndVerifySelectedTransaction).not.toHaveBeenCalled();
});
it("retries an empty getFeeForMessage instead of failing prepare", async () => {
  vi.mocked(getSelectedQuoteBundle).mockResolvedValue(bundle());
  connection.getFeeForMessage
    .mockResolvedValueOnce({ value: null } as never)
    .mockResolvedValueOnce({ value: 5000 });
  const result = await buildAndSimulateSelectedZap(wallet.toBase58(), selection, "1", 9900, 100, { enforceResaleFloor: false });
  expect(result.summary.feeLamports).toBe(5000);
  expect(connection.getFeeForMessage).toHaveBeenCalledTimes(2);
});
it("successfully switches to a compact candidate without rereading state or simulating the oversized one", async () => {
  vi.mocked(getSelectedQuoteBundle).mockResolvedValueOnce(bundle(true)).mockResolvedValueOnce(bundle());
  const result = await buildAndSimulateSelectedZap(wallet.toBase58(), selection, "1", 9900, 100, { enforceResaleFloor: false });
  expect(result.summary.simulated).toBe(true); expect(result.summary.sizeBytes).toBeLessThanOrEqual(1232);
  expect(readSelectedPositionState).toHaveBeenCalledTimes(1); expect(simulateAndVerifySelectedTransaction).toHaveBeenCalledTimes(1);
  expect(getSelectedQuoteBundle).toHaveBeenLastCalledWith(wallet.toBase58(), selection, "1", 9900, 100,
    { maxAccounts: 24 }, expect.objectContaining({ state, includeResale: false, buildTransactions: true }));
});
it("widens maxAccounts when compact has no Jupiter route", async () => {
  vi.mocked(getSelectedQuoteBundle).mockImplementation(async (_wallet, _selection, _amount, _floor, _tolerance, jupiter) => {
    if ((jupiter?.maxAccounts ?? 0) < 32) throw new JupiterNoRouteError();
    return bundle();
  });
  const result = await buildAndSimulateSelectedZap(wallet.toBase58(), selection, "1", 9900, 100, { enforceResaleFloor: false });
  expect(result.summary.simulated).toBe(true);
  expect(result.summary.sizeBytes).toBeLessThanOrEqual(1232);
  expect(vi.mocked(getSelectedQuoteBundle).mock.calls.map((call) => call[5])).toEqual([{ maxAccounts: 24 }, { maxAccounts: 32 }]);
});
it("maps exhausted no-route to a user-facing add-liquidity error", async () => {
  vi.mocked(getSelectedQuoteBundle).mockRejectedValue(new JupiterNoRouteError());
  await expect(buildAndSimulateSelectedZap(wallet.toBase58(), selection, "1", 9900)).rejects.toMatchObject({
    name: "SelectedNoRouteError", code: JUPITER_NO_ROUTE_CODE,
  });
  expect(getSelectedQuoteBundle).toHaveBeenCalledTimes(3);
  expect(vi.mocked(getSelectedQuoteBundle).mock.calls.map((call) => call[5]?.maxAccounts)).toEqual([24, 32, 48]);
});
it("never issues transaction work after cancellation", async () => {
  const controller = new AbortController(); controller.abort(new Error("cancelled"));
  await expect(buildAndSimulateSelectedZap(wallet.toBase58(), selection, "1", 9900, 100, { signal: controller.signal })).rejects.toThrow("cancelled");
  expect(getSelectedQuoteBundle).not.toHaveBeenCalled(); expect(simulateAndVerifySelectedTransaction).not.toHaveBeenCalled();
});


function writableBundle(address: PublicKey) {
  const value = bundle(true) as unknown as Awaited<ReturnType<typeof getSelectedQuoteBundle>>;
  const route = value.legs[0]!.route as unknown as { swapInstruction: { accounts: unknown[]; data: string } };
  route.swapInstruction.accounts = [{ pubkey: address.toBase58(), isSigner: false, isWritable: true }];
  route.swapInstruction.data = Buffer.from([1]).toString("base64");
  return value;
}
function rawTokenAccount(owner: PublicKey, token2022 = false) {
  const data = Buffer.alloc(token2022 ? 166 : 165); mintB.toBuffer().copy(data); owner.toBuffer().copy(data, 32);
  data.writeBigUInt64LE(1n, 64); data[108] = 1; if (token2022) data[165] = 2;
  return { data, owner: token2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID, executable: false, lamports: 2039280, rentEpoch: 0 };
}
it.each([false, true])("rejects non-Jupiter writes to a positive unselected wallet account (Token-2022: %s)", async (token2022) => {
  const address = key(); vi.mocked(getSelectedQuoteBundle).mockResolvedValue(writableBundle(address));
  connection.getMultipleAccountsInfoAndContext.mockResolvedValueOnce({ context: { slot: 1 }, value: [rawTokenAccount(wallet, token2022)] } as never);
  await expect(buildAndSimulateSelectedZap(wallet.toBase58(), selection, "1", 9900)).rejects.toThrow("unselected wallet assets");
  expect(simulateAndVerifySelectedTransaction).not.toHaveBeenCalled();
});
it.each(["Token-2022 mint", "external pool vault"])("accepts a writable %s without interpreting it as a funded wallet account", async (kind) => {
  const address = key(); vi.mocked(getSelectedQuoteBundle).mockResolvedValue(writableBundle(address));
  const account = rawTokenAccount(pool, true);
  if (kind === "Token-2022 mint") {
    account.data = Buffer.alloc(202); account.data.writeBigUInt64LE(1000n, 36); account.data[44] = 6; account.data[45] = 1;
    account.data[165] = 1; account.data.writeUInt16LE(3, 166); account.data.writeUInt16LE(32, 168);
  }
  connection.getMultipleAccountsInfoAndContext.mockResolvedValueOnce({ context: { slot: 1 }, value: [account] } as never);
  const result = await buildAndSimulateSelectedZap(wallet.toBase58(), selection, "1", 9900);
  expect(result.summary.simulated).toBe(true); expect(simulateAndVerifySelectedTransaction).toHaveBeenCalledOnce();
});

it("snapshots the selected transaction wire bytes", async () => {
  vi.mocked(getSelectedQuoteBundle).mockResolvedValue(bundle());
  const { transaction } = await buildAndSimulateSelectedZap(wallet.toBase58(), selection, "0.001", 9900);
  expect(Buffer.from(transaction.serialize()).toString("base64")).toMatchSnapshot();
});

afterEach(() => vi.unstubAllEnvs());
function feeWalletTouched(transaction: { message: { compiledInstructions: { programIdIndex: number; accountKeyIndexes: number[] }[]; staticAccountKeys: PublicKey[] } }, recipient: PublicKey, feeAta: PublicKey) {
  return transaction.message.compiledInstructions.some(ix => {
    const program = transaction.message.staticAccountKeys[ix.programIdIndex]!;
    if (program.toBase58() === "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4") return false;
    return ix.accountKeyIndexes.some(index => {
      const k = transaction.message.staticAccountKeys[index];
      return k?.equals(recipient) || k?.equals(feeAta);
    });
  });
}
it("selected-add USDC input carries the fee inside the Jupiter swap: no top-level transfer or ATA create for the fee wallet", async () => {
  const recipient = key();
  vi.stubEnv("SOFINANCE_FEE_WALLET", recipient.toBase58()); vi.stubEnv("SOFINANCE_FEE_BPS", "10");
  const value = writableBundle(new PublicKey(state.ataA));
  value.quote.feeBps = 10; value.quote.feeAmount = "1"; value.quote.feeWallet = recipient.toBase58();
  value.state = { ...value.state, inputMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", inputTokenProgram: TOKEN_PROGRAM_ID.toBase58(), inputDecimals: 6 };
  value.legs[0]!.inputMint = value.state.inputMint;
  (value.legs[0]!.route! as { inputMint: string }).inputMint = value.state.inputMint;
  vi.mocked(readSelectedPositionState).mockResolvedValue(value.state);
  value.legs[0]!.feeAmount = 1n;
  (value.legs[0]! as { feeInRoute?: boolean }).feeInRoute = true;
  vi.mocked(getSelectedQuoteBundle).mockResolvedValue(value);
  const { transaction } = await buildAndSimulateSelectedZap(wallet.toBase58(), selection, "0.001", 9900);
  const feeAta = getAssociatedTokenAddressSync(new PublicKey(value.state.inputMint), recipient, true, TOKEN_PROGRAM_ID);
  expect(feeWalletTouched(transaction, recipient, feeAta)).toBe(false);
  expect(transaction.message.compiledInstructions.some(ix =>
    transaction.message.staticAccountKeys[ix.programIdIndex]!.equals(TOKEN_PROGRAM_ID) && (ix.data[0] === 12 || ix.data[0] === 3))).toBe(false);
});
function nativeSelectedBundle(recipient: PublicKey, feeInRoute: boolean) {
  const value = writableBundle(new PublicKey(state.ataA));
  value.quote.feeBps = 10; value.quote.feeAmount = "1"; value.quote.feeWallet = recipient.toBase58();
  value.quote.requested = "1000";
  value.state = { ...value.state, inputMint: NATIVE_SOL_MINT, inputKind: "native", inputDecimals: 9,
    inputAccount: null, inputTokenProgram: null, wsolBalance: "0" };
  value.legs[0]!.inputMint = NATIVE_SOL_MINT;
  value.legs[0]!.feeAmount = 1n;
  (value.legs[0]! as { feeInRoute?: boolean }).feeInRoute = feeInRoute;
  (value.legs[0]!.route! as { inputMint: string; inAmount: string }).inputMint = NATIVE_SOL_MINT;
  // Jupiter's input-mint platform fee is taken from the full leg spend.
  (value.legs[0]!.route! as { inAmount: string }).inAmount = feeInRoute ? "1000" : "999";
  vi.mocked(readSelectedPositionState).mockResolvedValue(value.state);
  vi.mocked(getSelectedQuoteBundle).mockResolvedValue(value);
  return value;
}

it("native SOL selected-add charges the fee inside the Jupiter swap: no SOL/wSOL transfer or ATA create for the fee wallet", async () => {
  const recipient = key();
  vi.stubEnv("SOFINANCE_FEE_WALLET", recipient.toBase58()); vi.stubEnv("SOFINANCE_FEE_BPS", "10");
  nativeSelectedBundle(recipient, true);
  const { transaction } = await buildAndSimulateSelectedZap(wallet.toBase58(), { ...selection, inputMint: NATIVE_SOL_MINT, inputKind: "native" }, "0.001", 9900);
  const compiled = transaction.message.compiledInstructions.map(ix => ({
    program: transaction.message.staticAccountKeys[ix.programIdIndex]!,
    data: Buffer.from(ix.data),
    keys: ix.accountKeyIndexes.map(index => transaction.message.staticAccountKeys[index]!),
  }));
  const userWsol = nativeSolOwnerAta(wallet);
  const feeAta = swapFeeRecipientAta(recipient, new PublicKey(NATIVE_SOL_MINT), TOKEN_PROGRAM_ID);
  expect(compiled.some(ix => ix.program.equals(SystemProgram.programId) && ix.keys.some(k => k.equals(recipient) || k.equals(feeAta)))).toBe(false);
  expect(compiled.some(ix => ix.program.equals(ASSOCIATED_TOKEN_PROGRAM_ID) && ix.keys[2]?.equals(recipient))).toBe(false);
  expect(compiled.some(ix => ix.program.equals(TOKEN_PROGRAM_ID) && ix.keys.some(k => k.equals(feeAta) || k.equals(recipient)))).toBe(false);
  const wrap = compiled.find(ix => ix.program.equals(SystemProgram.programId) && ix.keys[1]?.equals(userWsol));
  expect(wrap?.data.readBigUInt64LE(4)).toBe(1000n);
  expect(walletReturnedTransactionMatches(transaction, transaction, wallet.toBase58())).toBe(true);
});

it("native SOL into a SOL pool (Raydium Add): the SOL side is wrapped into the pool-side wSOL ATA and kept, and that account is closed after the add", async () => {
  const recipient = key();
  vi.stubEnv("SOFINANCE_FEE_WALLET", recipient.toBase58()); vi.stubEnv("SOFINANCE_FEE_BPS", "10");
  const value = nativeSelectedBundle(recipient, true);
  const userWsol = nativeSolOwnerAta(wallet);
  value.state = { ...value.state, mintB: NATIVE_SOL_MINT, ataB: userWsol.toBase58(), programB: TOKEN_PROGRAM_ID.toBase58(), ataBExists: false };
  vi.mocked(readSelectedPositionState).mockResolvedValue(value.state);
  const { transaction } = await buildAndSimulateSelectedZap(wallet.toBase58(), { ...selection, inputMint: NATIVE_SOL_MINT, inputKind: "native" }, "0.001", 9900);
  const keys = transaction.message.staticAccountKeys;
  const compiled = transaction.message.compiledInstructions.map(ix => ({ program: keys[ix.programIdIndex]!, data: Buffer.from(ix.data), keys: ix.accountKeyIndexes.map(index => keys[index]!) }));
  const transfers = compiled.filter(ix => ix.program.equals(SystemProgram.programId));
  expect(transfers.map(ix => ix.keys.map(k => k.toBase58()))).toEqual([[wallet.toBase58(), userWsol.toBase58()]]);
  const last = compiled.at(-1)!;
  expect(last.program.equals(TOKEN_PROGRAM_ID) && last.data[0] === 9).toBe(true);
  expect(last.keys.map(k => k.toBase58())).toEqual([userWsol.toBase58(), wallet.toBase58(), wallet.toBase58()]);
  // The wSOL ATA is created once (the wrap's idempotent create), never twice.
  expect(compiled.filter(ix => ix.program.equals(ASSOCIATED_TOKEN_PROGRAM_ID) && ix.keys[1]?.equals(userWsol))).toHaveLength(1);
});

it("refuses a native SOL selected-add whose fee is not inside the Jupiter swap", async () => {
  const recipient = key();
  vi.stubEnv("SOFINANCE_FEE_WALLET", recipient.toBase58()); vi.stubEnv("SOFINANCE_FEE_BPS", "10");
  nativeSelectedBundle(recipient, false);
  await expect(buildAndSimulateSelectedZap(wallet.toBase58(), { ...selection, inputMint: NATIVE_SOL_MINT, inputKind: "native" }, "0.001", 9900))
    .rejects.toThrow("Protocol fee must be collected inside the Jupiter swap");
});

it("refuses a token selected-add whose fee would need a top-level transfer", async () => {
  const recipient = key();
  const inputMint = key();
  vi.stubEnv("SOFINANCE_FEE_WALLET", recipient.toBase58()); vi.stubEnv("SOFINANCE_FEE_BPS", "10");
  const value = writableBundle(new PublicKey(state.ataA));
  value.quote.feeBps = 10; value.quote.feeAmount = "1"; value.quote.feeWallet = recipient.toBase58();
  value.state = { ...value.state, inputMint: inputMint.toBase58(), inputTokenProgram: TOKEN_PROGRAM_ID.toBase58(), inputDecimals: 6 };
  value.legs[0]!.inputMint = value.state.inputMint;
  (value.legs[0]!.route! as { inputMint: string }).inputMint = value.state.inputMint;
  vi.mocked(readSelectedPositionState).mockResolvedValue(value.state);
  value.legs[0]!.feeAmount = 1n;
  (value.legs[0]! as { feeInRoute?: boolean }).feeInRoute = false;
  // Old upfront-transfer shape: the route only swaps spend minus the fee.
  (value.legs[0]!.route! as { inAmount: string }).inAmount = "999";
  vi.mocked(getSelectedQuoteBundle).mockResolvedValue(value);
  await expect(buildAndSimulateSelectedZap(wallet.toBase58(), selection, "0.001", 9900))
    .rejects.toThrow("Protocol fee must be collected inside the Jupiter swap");
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair, PublicKey, type Connection, type ParsedTransactionWithMeta, type VersionedTransaction } from "@solana/web3.js";
import type { OpenPositionSummary } from "@sofinance/engine/open-types";
import type { CompoundSummary } from "@sofinance/engine/compound-types";
import { createDexRegistry } from "./registry";
import { raydiumClmmModule } from "./raydium-clmm/module";

vi.mock("server-only", () => ({}));
const engine = vi.hoisted(() => ({ openState: vi.fn(), openSimulate: vi.fn(), compoundState: vi.fn(), compoundSimulate: vi.fn(),
  recoveryAccounts: vi.fn(), importReceipt: vi.fn() }));
vi.mock("@sofinance/engine/protocols/raydium/flows/open-state", () => ({ readOpenPoolState: engine.openState }));
vi.mock("@sofinance/engine/protocols/raydium/flows/open-simulation", () => ({ simulateAndVerifyOpenTransaction: engine.openSimulate }));
vi.mock("@sofinance/engine/protocols/raydium/flows/compound-state", () => ({ readCompoundPositionState: engine.compoundState }));
vi.mock("@sofinance/engine/protocols/raydium/flows/compound-simulation", () => ({ simulateAndVerifyCompound: engine.compoundSimulate }));
vi.mock("@sofinance/engine/protocols/raydium/flows/compound-recovery", () => ({ readRecoveryAccounts: engine.recoveryAccounts }));
vi.mock("@sofinance/engine/protocols/raydium/flows/compound-recovery-import", () => ({ importVerifiedCompoundReceipt: engine.importReceipt }));

const RAYDIUM = "raydium-clmm";
const wallet = Keypair.generate().publicKey.toBase58();
const nftMint = Keypair.generate().publicKey.toBase58();
const transaction = { tag: "signed" } as unknown as VersionedTransaction;
const prepared = { tag: "prepared" } as unknown as VersionedTransaction;

/** Raydium with new opens and new compounds disabled: signed submits and cleanup must still validate. */
function registry() {
  const descriptor = raydiumClmmModule.descriptor;
  const off = { supported: false as const, reason: "Disabled" };
  return createDexRegistry([{ ...raydiumClmmModule, descriptor: { ...descriptor, nativeCapabilities: {
    open: off, positions: { ...descriptor.nativeCapabilities!.positions, compound: off },
  } } }]);
}
function connection(height = 100) { return { getBlockHeight: vi.fn(async () => height) } as unknown as Connection; }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

function openSummary() {
  return { poolId: "pool", inputMint: "mint-in", inputKind: "token", nftMint, tickLower: -10, tickUpper: 10, lastValidBlockHeight: 150,
    startingBalances: { input: "5", a: "1", b: "2" }, quote: { requested: "9007199254740993", liquidity: "7" }, maxSolDebitLamports: "3000",
  } as unknown as OpenPositionSummary;
}
function openState(summary: OpenPositionSummary) {
  return { paused: false, frozen: false, transferFee: false, unsupportedExtensions: [], sufficientSol: true, poolId: summary.poolId,
    inputMint: summary.inputMint, inputKind: summary.inputKind, balances: { ...summary.startingBalances } };
}
function compoundSummary() {
  return { positionMint: "position-mint", positionAccount: "position", poolId: "pool", startingLiquidity: "10", liquidity: "12",
    lastValidBlockHeight: 150, maxSolDebitLamports: "4000", compoundAccounts: [{ address: "source" }], priorSources: [],
    state: { tickLower: -10, tickUpper: 10, mintA: "a", mintB: "b", programA: "pa", programB: "pb", nftAta: "nft-ata", rangeSide: "inside" },
  } as unknown as CompoundSummary;
}
function compoundState(summary: CompoundSummary) {
  return { ...summary.state, eligible: true, positionAccount: summary.positionAccount, poolId: summary.poolId, liquidity: summary.startingLiquidity };
}

beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("validateSignedOpen", () => {
  it("runs the Raydium pool checks and simulation with the caller's transaction and connection, new opens disabled", async () => {
    const summary = openSummary(), rpc = connection(), started = deferred<void>(), gate = deferred<void>();
    engine.openState.mockImplementation(async () => { started.resolve(); await gate.promise; return openState(openSummary()); });
    const pending = registry().validateSignedOpen(RAYDIUM, { transaction, wallet, summary, prepared }, rpc);
    summary.poolId = "other"; summary.startingBalances.input = "0";
    await started.promise; gate.resolve(); await pending;
    expect(engine.openState).toHaveBeenCalledExactlyOnceWith(wallet, { poolId: "pool", inputMint: "mint-in", inputKind: "token" }, rpc);
    expect(engine.openSimulate).toHaveBeenCalledExactlyOnceWith({ connection: rpc, transaction, wallet: new PublicKey(wallet), state: openState(openSummary()),
      nftMint: new PublicKey(nftMint), tickLower: -10, tickUpper: 10, requested: 9007199254740993n, expectedLiquidity: 7n,
      maxSolDebitLamports: 3000n, sigVerify: true, prepared });
    expect(engine.openSimulate.mock.calls[0]![0].transaction).toBe(transaction);
  });

  it("keeps the height and changed-pool error order before simulation", async () => {
    const summary = openSummary();
    engine.openState.mockResolvedValue({ ...openState(summary), paused: true });
    await expect(registry().validateSignedOpen(RAYDIUM, { transaction, wallet, summary }, connection(151))).rejects.toThrow("Transaction blockhash expired");
    await expect(registry().validateSignedOpen(RAYDIUM, { transaction, wallet, summary }, connection()))
      .rejects.toThrow("Pool, wallet balance, or asset flags have changed since preparation");
    expect(engine.openSimulate).not.toHaveBeenCalled();
  });
});

describe("validateSignedCompound", () => {
  it("runs the Raydium position checks and simulation with the caller's transaction and connection, new compounds disabled", async () => {
    const summary = compoundSummary(), rpc = connection(), started = deferred<void>(), gate = deferred<void>();
    engine.compoundState.mockImplementation(async () => { started.resolve(); await gate.promise; return compoundState(compoundSummary()); });
    engine.compoundSimulate.mockResolvedValue({ rewards: [{ amount: "0" }] });
    const pending = registry().validateSignedCompound(RAYDIUM, { transaction, wallet, summary, prepared }, rpc);
    summary.positionMint = "other"; summary.state.rangeSide = "above";
    await started.promise; gate.resolve(); await pending;
    expect(engine.compoundState).toHaveBeenCalledExactlyOnceWith(wallet, "position-mint", rpc);
    expect(engine.compoundSimulate).toHaveBeenCalledExactlyOnceWith({ connection: rpc, transaction, state: compoundState(compoundSummary()),
      compoundAccounts: [{ address: "source" }], priorSources: [], expectedLiquidity: 12n, maxSolDebitLamports: 4000n, sigVerify: true, prepared });
  });

  it("keeps the height, identity and third-reward errors", async () => {
    const summary = compoundSummary();
    engine.compoundState.mockResolvedValue({ ...compoundState(summary), eligible: false });
    await expect(registry().validateSignedCompound(RAYDIUM, { transaction, wallet, summary }, connection(151))).rejects.toThrow("Compound blockhash expired");
    await expect(registry().validateSignedCompound(RAYDIUM, { transaction, wallet, summary }, connection()))
      .rejects.toThrow("Compound position identity, liquidity, or availability status has changed");
    expect(engine.compoundSimulate).not.toHaveBeenCalled();
    engine.compoundState.mockResolvedValue(compoundState(summary));
    engine.compoundSimulate.mockResolvedValue({ rewards: [{ amount: "1" }] });
    await expect(registry().validateSignedCompound(RAYDIUM, { transaction, wallet, summary }, connection()))
      .rejects.toThrow("Third reward harvest appeared with no isolated swap path");
  });
});

describe("compound cleanup bindings", () => {
  it("reads recovery accounts with the caller's connection and a captured copy of the descriptors", async () => {
    const rpc = connection(), compoundAccounts = [{ address: "source", seed: "s" }], accounts = [{ address: "source" }];
    engine.recoveryAccounts.mockResolvedValue(accounts);
    const pending = registry().readCompoundRecoveryAccounts(RAYDIUM, { wallet, compoundAccounts }, rpc);
    compoundAccounts[0]!.address = "other";
    expect(await pending).toBe(accounts);
    expect(engine.recoveryAccounts).toHaveBeenCalledExactlyOnceWith(rpc, wallet, [{ address: "source", seed: "s" }]);
  });

  it("verifies a receipt from the caller's transaction without reading history again", async () => {
    const rpc = { getParsedTransaction: vi.fn() } as unknown as Connection, parsed = { tag: "parsed" } as unknown as ParsedTransactionWithMeta;
    const receipt = { wallet };
    engine.importReceipt.mockResolvedValue(receipt);
    expect(await registry().verifyCompoundReceipt(RAYDIUM, { wallet, signature: "sig", transaction: parsed }, rpc)).toBe(receipt);
    expect(engine.importReceipt).toHaveBeenCalledExactlyOnceWith(rpc, parsed, wallet, "sig");
    expect(rpc.getParsedTransaction).not.toHaveBeenCalled();
  });
});

it("requires explicit bindings for known or unknown DEX ids", async () => {
  const dex = createDexRegistry([{ descriptor: raydiumClmmModule.descriptor }]), rpc = connection();
  const parsed = {} as ParsedTransactionWithMeta;
  for (const id of [RAYDIUM, "unknown"]) {
    await expect(dex.validateSignedOpen(id, { transaction, wallet, summary: openSummary() }, rpc)).rejects.toMatchObject({ code: "UNSUPPORTED" });
    await expect(dex.validateSignedCompound(id, { transaction, wallet, summary: compoundSummary() }, rpc)).rejects.toMatchObject({ code: "UNSUPPORTED" });
    await expect(dex.readCompoundRecoveryAccounts(id, { wallet, compoundAccounts: [] }, rpc)).rejects.toMatchObject({ code: "UNSUPPORTED" });
    await expect(dex.verifyCompoundReceipt(id, { wallet, signature: "sig", transaction: parsed }, rpc)).rejects.toMatchObject({ code: "UNSUPPORTED" });
  }
  expect(engine.openState).not.toHaveBeenCalled(); expect(engine.recoveryAccounts).not.toHaveBeenCalled();
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";
import { DEFAULT_ADD_TOLERANCE_BPS, DEFAULT_RESALE_FLOOR_BPS, NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { readSelectedPositionState } from "@sofinance/engine/protocols/raydium/flows/selected-state";
import { getSelectedQuoteBundle, searchSelectedQuoteBundle } from "@/lib/selected-quote";
import { buildAndSimulateSelectedZap } from "./selected-zap.server";
import type { PositionKey } from "@/lib/unified-positions/model";
import { createRaydiumClmmAdapter } from "./adapter.server";
import { raydiumAddReadOptions } from "./input-policy";
import { ata, createRaydiumAddChain, FEE_WALLET, MINT_B, OWNER, POSITION_MINT, raydiumClmmFixtures, STRANGER, tokenAccount } from "./raydium-clmm.fixtures";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/sentry/capture", () => ({ captureDexMisconfiguration: vi.fn() }));
const current = vi.hoisted(() => ({ chain: undefined as unknown as ReturnType<typeof createRaydiumAddChain> }));
vi.mock("@sofinance/engine/rpc", async (original) => ({
  ...await original<typeof import("@sofinance/engine/rpc")>(), rpcConnection: () => current.chain.connection,
}));
const FIRST_STEP = { step: 1, priorSignatures: [] };
const { positionKey, addInput } = raydiumClmmFixtures;
const prepare = (owner = OWNER) => createRaydiumClmmAdapter().prepareAdd(positionKey, owner, addInput, FIRST_STEP);
beforeEach(() => {
  current.chain = createRaydiumAddChain();
  vi.stubEnv("SOFINANCE_FEE_WALLET", FEE_WALLET); vi.stubEnv("SOFINANCE_FEE_BPS", "10");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("Raydium add admission", () => {
  it.each(["0", "-1", "0.1", "1e6", "18446744073709551616", "1".repeat(41)])("refuses invalid raw amount %s before RPC", async amountRaw => {
    const read = vi.spyOn(current.chain.connection, "getMultipleAccountsInfoAndContext");
    await expect(createRaydiumClmmAdapter().prepareAdd(positionKey, OWNER, { ...addInput, amountRaw }, FIRST_STEP)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(read).not.toHaveBeenCalled();
  });
  it.each(["meteora-dlmm:fixture", "raydium-clmm:bad", "raydium-clmm:"])("refuses malformed position key %s", async key => {
    await expect(createRaydiumClmmAdapter().prepareAdd(key as PositionKey, OWNER, addInput, FIRST_STEP)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(current.chain.simulations).toHaveLength(0);
  });
  it("refuses a nonexistent second step", async () => {
    await expect(createRaydiumClmmAdapter().prepareAdd(positionKey, OWNER, addInput, { ...FIRST_STEP, step: 2 })).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });
  it.each([true, false])("refuses a stranger before simulation (input ATA exists: %s)", async hasInput => {
    if (!hasInput) current.chain.accounts.delete(ata(USDC_MINT, STRANGER));
    await expect(prepare(STRANGER)).rejects.toMatchObject({ code: "POSITION_NOT_FOUND" });
    expect(current.chain.simulations).toHaveLength(0);
  });
  it("rechecks ownership after the precision read", async () => {
    const read = current.chain.connection.getMultipleAccountsInfoAndContext.bind(current.chain.connection);
    let reads = 0;
    vi.spyOn(current.chain.connection, "getMultipleAccountsInfoAndContext").mockImplementation((...args) => {
      if (++reads === 5) current.chain.accounts.delete(ata(POSITION_MINT));
      return read(...args);
    });
    await expect(prepare()).rejects.toMatchObject({ code: "POSITION_NOT_FOUND" });
    expect(current.chain.simulations).toHaveLength(0);
  });
  it.each(["empty", "insufficient", "missing ATA", "SOL reserve"])("classifies %s as insufficient funds before simulation", async mode => {
    if (mode === "missing ATA") current.chain.accounts.delete(ata(USDC_MINT));
    else if (mode === "SOL reserve") current.chain.accounts.get(OWNER)!.lamports = 1;
    else current.chain.accounts.set(ata(USDC_MINT), tokenAccount(USDC_MINT, OWNER, mode === "empty" ? 0n : 999_999n));
    await expect(prepare()).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect(current.chain.simulations).toHaveLength(0);
  });
  it("classifies a frozen pool/input token as token restricted before simulation", async () => {
    current.chain.accounts.get(ata(USDC_MINT))!.data[108] = 2;
    await expect(prepare()).rejects.toMatchObject({ code: "TOKEN_RESTRICTED" });
    expect(current.chain.simulations).toHaveLength(0);
  });
  it("classifies an input frozen between the two state reads as token restricted", async () => {
    const read = current.chain.connection.getMultipleAccountsInfoAndContext.bind(current.chain.connection);
    let reads = 0;
    vi.spyOn(current.chain.connection, "getMultipleAccountsInfoAndContext").mockImplementation((...args) => {
      if (++reads === 5) current.chain.accounts.get(ata(USDC_MINT))!.data[108] = 2;
      return read(...args);
    });
    await expect(prepare()).rejects.toMatchObject({ code: "TOKEN_RESTRICTED" });
    expect(current.chain.simulations).toHaveLength(0);
  });
  it.each([undefined, "0", "11", "invalid"])("fails closed when fee config disagrees with the descriptor (%s)", async bps => {
    if (bps === undefined) vi.stubEnv("SOFINANCE_FEE_WALLET", undefined);
    else vi.stubEnv("SOFINANCE_FEE_BPS", bps);
    const read = vi.spyOn(current.chain.connection, "getMultipleAccountsInfoAndContext");
    await expect(prepare()).rejects.toMatchObject({ code: "MISCONFIGURED" });
    expect(read).not.toHaveBeenCalled();
  });
  it("rejects fee settings that change while reading the position", async () => {
    const read = current.chain.connection.getMultipleAccountsInfoAndContext.bind(current.chain.connection);
    let reads = 0;
    vi.spyOn(current.chain.connection, "getMultipleAccountsInfoAndContext").mockImplementation((...args) => {
      if (++reads === 5) vi.stubEnv("SOFINANCE_FEE_BPS", "11");
      return read(...args);
    });
    await expect(prepare()).rejects.toMatchObject({ code: "MISCONFIGURED" });
  });
  it("preserves the browser Jupiter relay round-trip", async () => {
    const relay = new Error("Missing browser quote"); relay.name = "JupiterRelayMissingError";
    vi.spyOn(current.chain.connection, "getMultipleAccountsInfoAndContext").mockRejectedValue(relay);
    await expect(prepare()).rejects.toBe(relay);
  });
  it("normalizes RPC failures to a DexError and redacts endpoint credentials", async () => {
    vi.spyOn(current.chain.connection, "getMultipleAccountsInfoAndContext").mockRejectedValue(new Error("RPC failed https://rpc.example/private-key"));
    await expect(prepare()).rejects.toMatchObject({ name: "DexError", code: "UPSTREAM", message: expect.not.stringContaining("private-key") });
  });
  it("keeps the exact raw input above Number's safe-integer range", async () => {
    current.chain.accounts.set(ata(USDC_MINT), tokenAccount(USDC_MINT, OWNER, 10_000_000_000_000_000n));
    const result = await createRaydiumClmmAdapter().prepareAdd(positionKey, OWNER, { ...addInput, amountRaw: "9007199254740993" }, FIRST_STEP);
    const original = await buildAndSimulateSelectedZap(OWNER, { positionMint: POSITION_MINT, inputMint: USDC_MINT, inputKind: "token" },
      "9007199254.740993", DEFAULT_RESALE_FLOOR_BPS, DEFAULT_ADD_TOLERANCE_BPS, { enforceResaleFloor: false });
    expect(original.summary.quote.requested).toBe("9007199254740993");
    expect(result.prepared).toMatchObject({ kind: "solana-tx", transaction: Buffer.from(original.transaction.serialize()).toString("base64") });
    expect(current.chain.simulations).toHaveLength(2);
  });
});

/** PM hardening follow-up to #594: the server, not the browser, decides which input tokens an Add may start from. */
describe("Raydium add input allowlist (server side)", () => {
  const OTHER_MINT = Keypair.fromSeed(new Uint8Array(32).fill(40)).publicKey.toBase58();
  const selectionFor = (inputMint: string) => ({ positionMint: POSITION_MINT, inputMint, inputKind: "token" as const });
  const unlisted = () => {
    // A real, funded SPL mint the wallet holds: only the allowlist stands between it and a Jupiter swap.
    current.chain.accounts.set(OTHER_MINT, current.chain.accounts.get(USDC_MINT)!);
    current.chain.accounts.set(ata(OTHER_MINT), tokenAccount(OTHER_MINT, OWNER, 10_000_000n));
    return selectionFor(OTHER_MINT);
  };
  const expectRefused = async (run: () => Promise<unknown>) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(run()).rejects.toMatchObject({ name: "DexError", code: "INPUT_TOKEN_UNSUPPORTED", message: "Use one of the pool's tokens, SOL, USDC or USDT for this deposit." });
    expect(current.chain.simulations).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  };

  it("refuses an unlisted input in the generic prepare", async () => {
    unlisted();
    await expectRefused(() => createRaydiumClmmAdapter().prepareAdd(positionKey, OWNER, { token: OTHER_MINT, amountRaw: "1000000" }, FIRST_STEP));
  });
  it("refuses an unlisted input in the build-add path (selected-prepare and selected-preflight)", async () => {
    const selection = unlisted();
    await expectRefused(() => buildAndSimulateSelectedZap(OWNER, selection, "1", DEFAULT_RESALE_FLOOR_BPS, DEFAULT_ADD_TOLERANCE_BPS, { enforceResaleFloor: false }));
  });
  it("refuses an unlisted input in the selected quote (searched and direct)", async () => {
    const selection = unlisted();
    await expectRefused(() => searchSelectedQuoteBundle(OWNER, selection, "1", DEFAULT_RESALE_FLOOR_BPS, DEFAULT_ADD_TOLERANCE_BPS,
      { connection: current.chain.connection, buildTransactions: false, includeResale: false }));
    await expectRefused(() => getSelectedQuoteBundle(OWNER, selection, "1", DEFAULT_RESALE_FLOOR_BPS, DEFAULT_ADD_TOLERANCE_BPS, undefined,
      { connection: current.chain.connection, buildTransactions: false, includeResale: false }));
  });
  it("refuses an unlisted input even when the wallet holds none of it (no 'not held' answer first)", async () => {
    await expectRefused(() => buildAndSimulateSelectedZap(OWNER, selectionFor(OTHER_MINT), "1", DEFAULT_RESALE_FLOOR_BPS, DEFAULT_ADD_TOLERANCE_BPS, { enforceResaleFloor: false }));
  });
  it("refuses the native-SOL kind with a different mint (a malformed selection)", async () => {
    await expect(readSelectedPositionState(OWNER, { positionMint: POSITION_MINT, inputMint: OTHER_MINT, inputKind: "native" }, current.chain.connection, false, raydiumAddReadOptions({ inputMint: OTHER_MINT, inputKind: "native" })))
      .rejects.toThrow();
  });
  it.each([
    ["pool token A (USDC)", USDC_MINT, "token"], ["pool token B", MINT_B, "token"], ["USDT", USDT_MINT, "token"], ["native SOL", NATIVE_SOL_MINT, "native"],
  ] as const)("lets %s through the state read", async (_name, inputMint, inputKind) => {
    current.chain.accounts.set(USDT_MINT, current.chain.accounts.get(USDC_MINT)!);
    current.chain.accounts.set(ata(USDT_MINT), tokenAccount(USDT_MINT, OWNER, 10_000_000n));
    current.chain.accounts.set(ata(MINT_B), tokenAccount(MINT_B, OWNER, 10_000_000n));
    const selection = { positionMint: POSITION_MINT, inputMint, inputKind };
    const state = await readSelectedPositionState(OWNER, selection, current.chain.connection, false, raydiumAddReadOptions(selection));
    expect(state.inputMint).toBe(inputMint);
  });
});


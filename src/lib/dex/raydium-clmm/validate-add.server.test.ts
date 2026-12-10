import { beforeEach, describe, expect, it, vi } from "vitest";
import { USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { testKeypair } from "@/lib/test-support/send-fixtures";
import { APP_SELECTED_SUBMIT, MCP_SELECTED_SUBMIT, type SelectedSubmitProfile } from "../add-submit";
import { RAYDIUM_INPUT_UNSUPPORTED_MESSAGE } from "./input-policy";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/engine-host", () => ({}));

const readSelectedPositionState = vi.fn();
const simulateAndVerifySelectedTransaction = vi.fn();
vi.mock("@sofinance/engine/protocols/raydium/flows/selected-state", () => ({
  readSelectedPositionState: (...args: unknown[]) => readSelectedPositionState(...args),
}));
vi.mock("@/lib/selected-simulation", () => ({
  simulateAndVerifySelectedTransaction: (...args: unknown[]) => simulateAndVerifySelectedTransaction(...args),
}));

const { validateRaydiumSignedAdd } = await import("./validate-add.server");

const wallet = testKeypair(11).publicKey;
const positionMint = testKeypair(12).publicKey.toBase58();
const mintA = "SPCXxPoolTokenAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const mintB = "SPCXxPoolTokenBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const otherMint = testKeypair(13).publicKey.toBase58();

const connection = { getBlockHeight: vi.fn(async () => 10) } as never;
const transaction = {} as never;

function permit(inputMint: string, inputKind: "native" | "token" = "token") {
  return {
    message: "add", wallet: wallet.toBase58(),
    selection: { positionMint, inputMint, inputKind },
    requested: "1000", floorBps: 0, expiresAt: 0, lastValidBlockHeight: 20,
    startingLiquidity: "1", expectedLiquidity: "2", rangeSide: "in",
    startingBalances: { input: "1000", a: "0", b: "0" },
  };
}

function okState(inputMint: string, inputKind: "native" | "token" = "token") {
  return {
    ownsNft: true, paused: false, frozen: false, transferFee: false, unsupportedExtensions: [],
    sufficientSol: true, positionMint, inputMint, inputKind, liquidity: "1", rangeSide: "in",
    wsolBalance: "0",
    balances: { input: "1000", a: "0", b: "0" },
  };
}

async function run(inputMint: string, profile: SelectedSubmitProfile = APP_SELECTED_SUBMIT, inputKind: "native" | "token" = "token") {
  return validateRaydiumSignedAdd(
    { transaction, wallet, permitInput: permit(inputMint, inputKind) },
    connection,
    profile,
  );
}

describe("validateRaydiumSignedAdd input allowlist (signed-submit second line of defense)", () => {
  beforeEach(() => {
    readSelectedPositionState.mockReset();
    simulateAndVerifySelectedTransaction.mockReset().mockResolvedValue(undefined);
    (connection as { getBlockHeight: ReturnType<typeof vi.fn> }).getBlockHeight.mockResolvedValue(10);
    // The production read runs inputPolicy itself; the mock does the same so a refusal beats the rest of validate.
    readSelectedPositionState.mockImplementation(async (_w, selection, _c, _empty, options: { inputPolicy?: (pool: { mintA: string; mintB: string }) => void }) => {
      options?.inputPolicy?.({ mintA, mintB });
      return okState(selection.inputMint, selection.inputKind);
    });
  });

  it("passes the same Raydium add read options (input policy, no display prices) into the state read", async () => {
    await run(USDC_MINT);
    expect(readSelectedPositionState).toHaveBeenCalledTimes(1);
    const options = readSelectedPositionState.mock.calls[0]![4] as { displayPrices?: boolean; inputPolicy?: unknown };
    expect(options.displayPrices).toBe(false);
    expect(typeof options.inputPolicy).toBe("function");
    expect(simulateAndVerifySelectedTransaction).toHaveBeenCalledTimes(1);
  });

  it.each([["USDC", USDC_MINT], ["USDT", USDT_MINT], ["pool token A", mintA]])("allows %s on both submit profiles", async (_name, mint) => {
    await expect(run(mint, APP_SELECTED_SUBMIT)).resolves.toBeUndefined();
    await expect(run(mint, MCP_SELECTED_SUBMIT)).resolves.toBeUndefined();
  });

  it("refuses an input mint that is not on the allowlist with INPUT_TOKEN_UNSUPPORTED and does not simulate", async () => {
    await expect(run(otherMint)).rejects.toMatchObject({
      name: "DexError",
      code: "INPUT_TOKEN_UNSUPPORTED",
      message: RAYDIUM_INPUT_UNSUPPORTED_MESSAGE,
    });
    expect(simulateAndVerifySelectedTransaction).not.toHaveBeenCalled();
  });
});

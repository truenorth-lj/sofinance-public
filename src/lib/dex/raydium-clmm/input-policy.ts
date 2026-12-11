import type { PositionSelection } from "@sofinance/engine/selected-types";
import type { SelectedStateReadOptions } from "@sofinance/engine/protocols/raydium/flows/selected-state";
import { depositInputTokens } from "../add-ui";
import { DexError } from "../errors";
import { raydiumClmmDescriptor } from "./descriptor";

export const RAYDIUM_INPUT_UNSUPPORTED_MESSAGE = "Use one of the pool's tokens, SOL, USDC or USDT for this deposit.";

/**
 * The server's own check that a Raydium Add may start from this input: the pool's two tokens, plus the descriptor's
 * `depositInputs.extra` (SOL, USDC, USDT). It is the same list the Add panel offers (`depositInputTokens`), so the UI
 * and the server cannot disagree. The browser's choice is never trusted: a request for any other mint is refused
 * with `INPUT_TOKEN_UNSUPPORTED` before any balance read, Jupiter quote or transaction is built.
 */
export function assertRaydiumAddInput(pool: { mintA: string; mintB: string }, selection: Pick<PositionSelection, "inputMint" | "inputKind">): void {
  const ref = (id: string) => ({ id, symbol: null, decimals: 0 });
  const allowed = depositInputTokens(raydiumClmmDescriptor.meta.depositInputs, { tokenA: ref(pool.mintA), tokenB: ref(pool.mintB) });
  if (!allowed.some((token) => token.id === selection.inputMint)) {
    throw new DexError("INPUT_TOKEN_UNSUPPORTED", RAYDIUM_INPUT_UNSUPPORTED_MESSAGE);
  }
}

/** Read options for every Raydium Add read that takes its input from the request: the allowlist runs inside the state read. */
export const raydiumAddReadOptions = (selection: Pick<PositionSelection, "inputMint" | "inputKind">): SelectedStateReadOptions => ({
  displayPrices: false,
  inputPolicy: (pool) => assertRaydiumAddInput(pool, selection),
});

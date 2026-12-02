import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "./ids";

/**
 * Raydium Create-position may start from SOL, USDC, USDT, or either pool mint.
 * Quote, prepare, and open all reach this through `assertOpenInputAsset`
 * (`readOpenPoolState`). The 10 bps protocol fee stays Jupiter `platformFeeBps`
 * on the input mint, paid into the fee wallet's pre-created ATA. This check
 * does not create fee accounts or change that collection path.
 */
export function openPositionInputAllowed(inputMint: string, mintA: string, mintB: string): boolean {
  return inputMint === NATIVE_SOL_MINT || inputMint === USDC_MINT || inputMint === USDT_MINT
    || inputMint === mintA || inputMint === mintB;
}

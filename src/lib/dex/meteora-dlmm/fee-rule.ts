import "@/lib/engine-host";
import "server-only";

import { SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { assertNoDirectFeeWalletInstructions, type SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { isOwnSolWrapTransfer } from "@/lib/dex/native-sol-input";

export class MeteoraSystemTransferError extends Error {
  constructor() {
    super("Meteora transactions must not contain a bare SystemProgram transfer");
    this.name = "MeteoraSystemTransferError";
  }
}

/**
 * Guard every Meteora transaction: no direct fee-wallet instruction of any kind (#219: no transfer to it,
 * no fee-wallet ATA created) and no bare top-level SystemProgram transfer (Phantom flags those). A native-SOL deposit's
 * wrap of the signer's SOL into its own wSOL account is not a bare transfer (`isOwnSolWrapTransfer`).
 */
export function assertMeteoraFeeRule(instructions: TransactionInstruction[], config: SwapFeeConfig) {
  assertNoDirectFeeWalletInstructions(instructions, config.wallet);
  for (const ix of instructions) {
    if (isOwnSolWrapTransfer(ix)) continue;
    if (ix.programId.equals(SystemProgram.programId) && ix.data.length >= 4 && ix.data.readUInt32LE(0) === 2) throw new MeteoraSystemTransferError();
  }
}

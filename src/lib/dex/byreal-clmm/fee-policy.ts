import type { FeePolicy } from "../types";

/**
 * Byreal's swap fee. The rate lives only in this file.
 *
 * Deposit (open and add) matches the other Solana venues: 10 bps on each swapped leg, and
 * nothing on a pool token deposited directly. Wrapping native SOL into the wallet's own wSOL
 * is not a swap and is not charged. The charge is the sum of the per-leg fees, not one fee
 * on the summed spend. Withdrawing the pool tokens is not charged. Withdrawing to USDC
 * would charge 10 bps on each converted leg; Byreal withdraws the pool tokens only today,
 * so that rule has no path. Compound stays uncharged because Byreal has no compound.
 * Every fee is taken inside the Jupiter swap, never as a transfer.
 *
 * This object stays distinct from `SOLANA_SWAP_FEE_POLICY`: Orca's compound uses the
 * swap rate, and Byreal does not compound.
 */
export const BYREAL_SWAP_FEE_BPS = 10;

export const BYREAL_CLMM_FEE_POLICY: FeePolicy = Object.freeze({
  open: Object.freeze({ kind: "swap-input-bps", bps: BYREAL_SWAP_FEE_BPS }),
  add: Object.freeze({ kind: "swap-input-bps", bps: BYREAL_SWAP_FEE_BPS }),
  compound: Object.freeze({ kind: "none" }),
  claim: Object.freeze({ kind: "none" }),
  withdrawPoolTokens: Object.freeze({ kind: "none" }),
  withdrawUsdc: Object.freeze({ kind: "swap-output-bps", bps: BYREAL_SWAP_FEE_BPS }),
});

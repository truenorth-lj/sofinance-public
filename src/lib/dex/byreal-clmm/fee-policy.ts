import type { FeePolicy } from "../types";

/**
 * Byreal's swap fee. The rate lives only in this file.
 *
 * Pending confirmation: the same rules as the other Solana venues (10 bps on a swapped
 * leg of an open or an add; a direct deposit of a pool token is not charged; withdrawing
 * the pool tokens is not charged). Withdrawing to USDC would charge 10 bps on each
 * converted leg. Byreal withdraws the pool tokens only today, so that rule has no path.
 * Every fee is taken inside the Jupiter swap, never as a transfer.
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

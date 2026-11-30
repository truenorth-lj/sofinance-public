/**
 * SoFinance's Solana swap-fee copy, in one place: Raydium's native open / withdraw panels and any registry DEX that
 * charges the same policy (Orca, `meta.feeCopy`) read it from here, so the two never drift apart. The rate comes from
 * the caller's policy (bps), never a second constant.
 */
export const swapFeePct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

/** The deposit (open / add) fee explanation: Raydium's "Protocol fee" help. */
export const solanaDepositFeeHelp = (bps: number) =>
  `SoFinance takes ${swapFeePct(bps)} of the part of your deposit that is swapped, in the token you deposit, as the Jupiter platform fee inside that swap. Any part deposited without a swap is not charged. There is no separate transfer to the fee wallet. This is not a performance fee on LP fees.`;

/** The withdraw-to-USDC (or another single token) fee line: Raydium's withdraw preview. */
export const conversionFeeLine = (bps: number) => `Conversion fee: ${swapFeePct(bps)} on converted tokens only`;

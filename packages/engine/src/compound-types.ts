import type { SelectedPositionState } from "./protocols/raydium/flows/selected-state";

// Execution certainty is separate from whether the yield ledger can be reconstructed.
export type CompoundChainStatus = "pending" | "success" | "failed" | "expired" | "unknown";

export type CompoundReward = {
  index: number; mint: string; vault: string; program: string; decimals: number;
  account: string; estimatedAmount: string; compounded: boolean;
};
export type CompoundPositionState = SelectedPositionState & {
  eligible: boolean; reason: string | null; status: number;
  vaultA: string; vaultB: string; tickSpacing: number;
  fees: { a: string; b: string }; rewards: CompoundReward[];
};
export type CompoundAccount = {
  seed: string; address: string; mint: string; program: string;
  space: number; rentLamports: number;
};
export type CompoundSwap = {
  inputMint: string; outputMint: string; inputAmount: string;
  quotedOutputAmount: string; minOutputAmount: string; simulatedOutputAmount?: string;
  inputDecimals: number; outputDecimals: number; poolId: string; sqrtPriceAfterX64: string;
  feeBps?: number; feeAmount?: string;
  poolFeeAmount?: string;
};
export type CompoundPriorSource = {
  sourceSignature: string; address: string; mint: string; program: string;
  amount: string; destination: string; refundLamports: number;
};
export type CompoundSummary = {
  operation: "compound"; simulated: true; state: CompoundPositionState;
  positionMint: string; positionAccount: string; poolId: string;
  startingLiquidity: string; liquidity: string; amountMaxA: string; amountMaxB: string;
  compoundAccounts: [CompoundAccount, CompoundAccount];
  swaps?: CompoundSwap[]; priorSources?: CompoundPriorSource[];
  simulatedHarvest: { a: string; b: string };
  simulatedRewards: { mint: string; amount: string; compounded: boolean }[];
  simulatedEndingLiquidity: string; simulatedDustA: string; simulatedDustB: string;
  simulatedSolDebitLamports: string; maxSolDebitLamports: string;
  /** Wallet SOL at simulation (before this transaction). Used to budget overlapping Compound all rows. */
  walletLamports?: string;
  /** User ATAs this transaction would create. Already-existing ATAs are omitted so overlapping rows do not reserve their rent. */
  createdAtaAddresses?: string[];
  feeBps: number; feeAmount: string; feeWallet: string | null;
  feeLamports: number; rentLamports: number; sizeBytes: number; unitsConsumed?: number;
  nonRefundableRentLamports?: string;
  blockhash: string; lastValidBlockHeight: number; simulatedAt: number; expiresAt: number;
};

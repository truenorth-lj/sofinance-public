import "@/lib/engine-host";
import "server-only";
import { readCompoundPositionState } from "@sofinance/engine/protocols/raydium/flows/compound-state";
import { simulateAndVerifyCompound } from "@sofinance/engine/protocols/raydium/flows/compound-simulation";
import type { ValidateSignedCompound } from "../compound-submit";

/** Protocol admission and simulation only; the common sender keeps the expiry and payer checks and the broadcast. */
export const validateRaydiumSignedCompound: ValidateSignedCompound = async ({ transaction, wallet, summary, prepared }, connection) => {
  const [height, state] = await Promise.all([
    connection.getBlockHeight("confirmed"), readCompoundPositionState(wallet, summary.positionMint, connection),
  ]);
  if (height > summary.lastValidBlockHeight) throw new Error("Compound blockhash expired");
  if (!state.eligible || state.positionAccount !== summary.positionAccount || state.poolId !== summary.poolId ||
    state.tickLower !== summary.state.tickLower || state.tickUpper !== summary.state.tickUpper ||
    state.liquidity !== summary.startingLiquidity || state.mintA !== summary.state.mintA || state.mintB !== summary.state.mintB ||
    state.programA !== summary.state.programA || state.programB !== summary.state.programB ||
    state.nftAta !== summary.state.nftAta || state.rangeSide !== summary.state.rangeSide) {
    throw new Error("Compound position identity, liquidity, or availability status has changed");
  }
  const verified = await simulateAndVerifyCompound({ connection, transaction, state,
    compoundAccounts: summary.compoundAccounts, priorSources: summary.priorSources, expectedLiquidity: BigInt(summary.liquidity),
    maxSolDebitLamports: BigInt(summary.maxSolDebitLamports), sigVerify: true, prepared });
  if (verified.rewards.some((reward) => BigInt(reward.amount) > 0n)) {
    throw new Error("Third reward harvest appeared with no isolated swap path, cannot fully reinvest; transaction not sent");
  }
};

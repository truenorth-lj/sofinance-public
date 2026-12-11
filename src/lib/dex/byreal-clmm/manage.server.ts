import "@/lib/engine-host";
import "server-only";

import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { byrealAmountsForLiquidity } from "@sofinance/engine/protocols/byreal/amounts";
import { byrealClosePositionInstruction, byrealDecreaseLiquidityInstruction } from "@sofinance/engine/protocols/byreal/instructions";
import { decodeByrealPersonalPosition, isByrealPersonalPosition } from "@sofinance/engine/protocols/byreal/layout";
import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
import { assertOpenTransactionSize, compileCompactOpenTransaction } from "@sofinance/engine/open-transaction";
import { ATOMIC_COMPUTE_UNIT_LIMIT, measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import type { DexDepositInput, WithdrawRequest } from "../adapter";
import { DexError, DexUnsupportedError } from "../errors";
import { assertAddSolBudget } from "../add-sol-need.server";
import { assertDepositInputBalance } from "../native-sol-input";
import { withSwapLegSimulationRetry } from "../swap-sim-retry";
import {
  SIGNATURE_LAMPORTS, accountData, assertSwapOnlyFeeRule, compileV0, cuLimit, depositIntermediateRentAllowance, encode, missingTokenAccountRents, simulate, sol, sumRent, tokenAccount,
  type BuiltStep, type NewTokenAccount,
} from "../solana-step.server";
import {
  compileByrealDeposit, planByrealDeposit, poolTokenAccounts, readByrealPool, readOwnedByrealPosition, type ByrealOpenDeps,
} from "./open.server";
import { assertSimulatedDepositSpend } from "../solana-open.server";

const BPS = 10_000n;

function ataCreates(pool: Awaited<ReturnType<typeof readByrealPool>>, owner: PublicKey, exists: { ata0: boolean; ata1: boolean }): TransactionInstruction[] {
  const { ata0, ata1 } = poolTokenAccounts(pool, owner);
  return [
    ...(exists.ata0 ? [] : [createAssociatedTokenAccountIdempotentInstruction(owner, ata0, owner, new PublicKey(pool.state.mint0), new PublicKey(pool.tokenProgram0))]),
    ...(exists.ata1 ? [] : [createAssociatedTokenAccountIdempotentInstruction(owner, ata1, owner, new PublicKey(pool.state.mint1), new PublicKey(pool.tokenProgram1))]),
  ];
}

export async function buildByrealAdd(deps: ByrealOpenDeps, positionMint: string, owner: string, input: DexDepositInput): Promise<BuiltStep & { createdTokenAccounts: NewTokenAccount[] }> {
  const owned = await readOwnedByrealPosition(deps.connection, positionMint, owner, null);
  const pool = await readByrealPool(deps, owned.position.poolId);
  const plan = await planByrealDeposit(deps, { owner, input, slippageBps: SLIPPAGE_BPS }, pool, { tickLower: owned.position.tickLower, tickUpper: owned.position.tickUpper }, "add");
  const wallet = new PublicKey(owner);
  const { ata0, ata1 } = poolTokenAccounts(pool, wallet);
  const [ata0Info, ata1Info, walletInfo] = await deps.connection.getMultipleAccountsInfo([ata0, ata1, wallet], "confirmed");
  const exists = { ata0: Boolean(ata0Info), ata1: Boolean(ata1Info) };
  const inputProgram = input.token === pool.state.mint0 ? pool.tokenProgram0 : input.token === pool.state.mint1 ? pool.tokenProgram1 : TOKEN_PROGRAM_ID.toBase58();
  const inputAta = input.token === pool.state.mint0 ? ata0 : input.token === pool.state.mint1 ? ata1
    : getAssociatedTokenAddressSync(new PublicKey(input.token), wallet, true, new PublicKey(inputProgram));
  const inputInfo = inputAta.equals(ata0) ? ata0Info : inputAta.equals(ata1) ? ata1Info : await deps.connection.getAccountInfo(inputAta, "confirmed");
  const balance = tokenAccount(inputInfo ?? null, inputAta, wallet, input.token, inputProgram);
  const walletLamports = BigInt(walletInfo?.lamports ?? 0);
  assertDepositInputBalance({ inputMint: plan.inputMint, amount: plan.amount, tokenBalance: balance.amount, walletLamports, solNeedLamports: 0n });
  const created = await missingTokenAccountRents(deps.connection, [...(exists.ata0 ? [] : [pool.state.mint0]), ...(exists.ata1 ? [] : [pool.state.mint1])]);
  const allowance = await depositIntermediateRentAllowance(deps.connection) + sumRent(created);
  // The same SOL rule as Meteora's add: fees, new token accounts, temporary swap accounts and the MIN_SOL_LAMPORTS reserve.
  assertAddSolBudget({ inputMint: plan.inputMint, amount: plan.amount, tokenBalance: balance.amount, walletLamports, allowanceLamports: allowance });
  const latest = await deps.connection.getLatestBlockhash("confirmed");
  const accounts = {
    pool: new PublicKey(pool.poolId), owner: wallet, nftMint: new PublicKey(positionMint), nftAccount: owned.positionTokenAccount,
    tickLower: owned.position.tickLower, tickUpper: owned.position.tickUpper, tickSpacing: pool.state.tickSpacing,
    tokenAccount0: ata0, tokenAccount1: ata1,
    vault0: new PublicKey(pool.state.vault0), vault1: new PublicKey(pool.state.vault1),
    mint0: new PublicKey(pool.state.mint0), mint1: new PublicKey(pool.state.mint1),
  };
  const creates = ataCreates(pool, wallet, exists);
  const { built, sim } = await withSwapLegSimulationRetry({
    dex: "byreal-clmm", op: "add",
    build: async (excludeDexes) => {
      const compiled = await compileByrealDeposit(deps, plan, owner, accounts, latest.blockhash, true, excludeDexes, balance.amount);
      const instructions = [compiled.instructions[0]!, ...creates, ...compiled.instructions.slice(1)];
      const transaction = compileCompactOpenTransaction({ payerKey: wallet, recentBlockhash: latest.blockhash, instructions }, compiled.tables).transaction;
      return { built: { transaction, instructions }, programIds: instructions.map((ix) => ix.programId.toBase58()) };
    },
    simulate: (next) => simulate(deps.connection, next.transaction, [owned.positionAddress, wallet, inputAta], owned.slot, "add"),
  });
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isByrealPersonalPosition(after) || decodeByrealPersonalPosition(after).liquidity <= owned.position.liquidity) {
    throw new DexError("UPSTREAM", "The add simulation added no liquidity to the position, so nothing was sent.");
  }
  assertSimulatedDepositSpend(plan, { inputAta, inputBalance: balance.amount, walletLamports }, sim, allowance, "add");
  assertOpenTransactionSize(built.transaction);
  return { transaction: encode(built.transaction), lastValidBlockHeight: latest.lastValidBlockHeight, createdTokenAccounts: created };
}

type ByrealWithdrawBuilt = BuiltStep & { full: boolean; bps: number; rentRefundLamports: bigint; createdTokenAccounts: NewTokenAccount[] };

export async function buildByrealWithdraw(deps: ByrealOpenDeps, positionMint: string, owner: string, request: WithdrawRequest): Promise<ByrealWithdrawBuilt> {
  if (request.output !== "pool-tokens") throw new DexUnsupportedError("Byreal withdrawals pay out the pool's two tokens only.");
  if (!(request.fraction > 0 && request.fraction <= 1)) throw new DexError("INVALID_REQUEST", "The withdraw share must be above 0 and at most 100%.");
  const owned = await readOwnedByrealPosition(deps.connection, positionMint, owner, null);
  const pool = await readByrealPool(deps, owned.position.poolId);
  if ((pool.state.status & 2) !== 0) throw new DexError("UNSUPPORTED", "This Byreal pool is not allowing withdrawals right now.");
  const { position } = owned;
  if (position.liquidity === 0n && request.fraction < 1) throw new DexError("INVALID_REQUEST", "This Byreal position holds no liquidity to withdraw.");
  const bps = Math.round(request.fraction * 10_000);
  const full = bps >= 10_000;
  if (full && position.rewardOwed !== 0n) {
    throw new DexError("UNSUPPORTED", "This position still has on-chain reward tokens owed. Withdraw part of it here; a full close has to wait until those rewards are cleared.");
  }
  const liquidity = full ? position.liquidity : (position.liquidity * BigInt(bps)) / BPS;
  if (!full && liquidity <= 0n) throw new DexError("INVALID_REQUEST", "That share is too small to withdraw anything. Pick a larger share.");
  const wallet = new PublicKey(owner);
  const { ata0, ata1 } = poolTokenAccounts(pool, wallet);
  const [ata0Info, ata1Info, walletInfo] = await deps.connection.getMultipleAccountsInfo([ata0, ata1, wallet], "confirmed");
  const exists = { ata0: Boolean(ata0Info), ata1: Boolean(ata1Info) };
  const created = await missingTokenAccountRents(deps.connection, [...(exists.ata0 ? [] : [pool.state.mint0]), ...(exists.ata1 ? [] : [pool.state.mint1])]);
  const createdRent = sumRent(created);
  const estimate = byrealAmountsForLiquidity(liquidity, pool.state.sqrtPriceX64, position.tickLower, position.tickUpper, false);
  const min = (amount: bigint) => (amount * (BPS - BigInt(SLIPPAGE_BPS))) / BPS;
  const accounts = {
    pool: new PublicKey(pool.poolId), owner: wallet, nftMint: new PublicKey(positionMint), nftAccount: owned.positionTokenAccount,
    tickLower: position.tickLower, tickUpper: position.tickUpper, tickSpacing: pool.state.tickSpacing,
    tokenAccount0: ata0, tokenAccount1: ata1, recipient0: ata0, recipient1: ata1,
    vault0: new PublicKey(pool.state.vault0), vault1: new PublicKey(pool.state.vault1),
    mint0: new PublicKey(pool.state.mint0), mint1: new PublicKey(pool.state.mint1),
  };
  const decrease = liquidity > 0n || position.tokenFeesOwed0 > 0n || position.tokenFeesOwed1 > 0n
    ? [byrealDecreaseLiquidityInstruction(accounts, { liquidity, amount0Min: min(estimate.amount0), amount1Min: min(estimate.amount1) })]
    : [];
  if (full && !owned.nftProgram.equals(TOKEN_2022_PROGRAM_ID)) {
    throw new DexError("UNSUPPORTED", "This Byreal position uses an NFT type this app cannot close. Reduce it here, or close it on Byreal.");
  }
  const body = full
    ? [...decrease, byrealClosePositionInstruction({ owner: wallet, nftMint: new PublicKey(positionMint), nftAccount: owned.positionTokenAccount, nftTokenProgram: owned.nftProgram })]
    : decrease;
  const latest = await deps.connection.getLatestBlockhash("confirmed");
  const instructions = [cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT), ...ataCreates(pool, wallet, exists), ...body];
  assertSwapOnlyFeeRule(instructions, deps.feeConfig());
  const walletLamports = BigInt(walletInfo?.lamports ?? 0);
  if (walletLamports < createdRent + SIGNATURE_LAMPORTS) {
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL to withdraw: add about ${sol(createdRent + SIGNATURE_LAMPORTS - walletLamports)} SOL.`);
  }
  const sim = await simulate(deps.connection, compileV0(wallet, latest.blockhash, instructions), [owned.positionAddress, wallet], owned.slot, "withdraw");
  if (full && accountData(sim.accounts?.[0])) throw new DexError("UPSTREAM", "The withdraw simulation did not close the position, so nothing was sent.");
  const solDebit = walletLamports - BigInt(sim.accounts?.[1]?.lamports ?? 0);
  if (!full && solDebit > createdRent + SIGNATURE_LAMPORTS) throw new DexError("UPSTREAM", "The withdraw simulation spends more SOL than the fees shown, so nothing was sent.");
  const transaction = compileV0(wallet, latest.blockhash, [cuLimit(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)), ...instructions.slice(1)]);
  assertOpenTransactionSize(transaction);
  const lamportsAfter = BigInt(sim.accounts?.[1]?.lamports ?? 0);
  const rentRefundLamports = full ? lamportsAfter + createdRent + SIGNATURE_LAMPORTS - walletLamports : 0n;
  return {
    transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, full, bps: full ? 10_000 : bps,
    rentRefundLamports: rentRefundLamports > 0n ? rentRefundLamports : 0n, createdTokenAccounts: created,
  };
}

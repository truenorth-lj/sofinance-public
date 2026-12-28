import "@/lib/engine-host";
import { transactionIntermediateAccounts, verifyIntermediateAccounts } from "@sofinance/engine/swap/instructions";
import "server-only";

import { decodeRaydiumPersonalPosition } from "@sofinance/engine/protocols/raydium/position-snapshot";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { MIN_SOL_LAMPORTS, NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { assertOriginalPoolAssetsUnspent, decodeTokenAccount, simulatedInputSpend, simulationTokenDust } from "@sofinance/engine/simulate-token-accounts";
import { walletPriorityFeeAllowance } from "@sofinance/engine/wallet-priority-fee";
import { withContextSlotRetry } from "@sofinance/engine/rpc/context-slot";
import type { SelectedPositionState } from "@sofinance/engine/protocols/raydium/flows/selected-state";
import { DexError } from "@/lib/dex/errors";
import { classifySimulationRejection } from "@/lib/dex/simulation-rejection";

type VerifyInput = {
  connection: Connection; transaction: VersionedTransaction; wallet: PublicKey;
  state: SelectedPositionState; requested: bigint; expectedLiquidity: bigint; sigVerify: boolean; useStateSnapshot?: boolean;
  /** Prepared message; wallet-raised ComputeBudget priority is allowed up to 0.01 SOL extra. */
  prepared?: VersionedTransaction;
};

export async function simulateAndVerifySelectedTransaction(input: VerifyInput) {
  const { connection, transaction, wallet, state, requested, expectedLiquidity, sigVerify } = input;
  const nftAta = new PublicKey(state.nftAta);
  const ataA = new PublicKey(state.ataA);
  const ataB = new PublicKey(state.ataB);
  const inputAta = state.inputKind === "token" ? new PublicKey(state.inputAccount!) : null;
  const wsolAta = state.inputKind === "native"
    ? getAssociatedTokenAddressSync(new PublicKey(NATIVE_SOL_MINT), wallet, false, TOKEN_PROGRAM_ID) : null;
  const keys = [...new Map([nftAta, ataA, ataB, ...(inputAta ? [inputAta] : []), ...(wsolAta ? [wsolAta] : [])]
    .map((key) => [key.toBase58(), key])).values()];
  const beforeInfos = input.useStateSnapshot ? [] : (await connection.getMultipleAccountsInfoAndContext(keys, "confirmed")).value;
  const before = new Map(keys.map((key, index) => [key.toBase58(), beforeInfos[index] ?? null] as const));
  const tokenBefore = (key: PublicKey, program: string, mint: string) =>
    decodeTokenAccount(before.get(key.toBase58()) ?? null, key, new PublicKey(program), wallet, new PublicKey(mint));
  const nftBefore = input.useStateSnapshot ? (state.ownsNft ? 1n : 0n) : tokenBefore(nftAta, state.nftProgram, state.positionMint);
  if (nftBefore !== 1n) throw new Error("Selected position NFT ATA no longer held by wallet");
  const amountA = input.useStateSnapshot ? BigInt(state.balances.a) : tokenBefore(ataA, state.programA, state.mintA);
  const amountB = input.useStateSnapshot ? BigInt(state.balances.b) : tokenBefore(ataB, state.programB, state.mintB);
  const inputBefore = inputAta ? (input.useStateSnapshot ? BigInt(state.balances.input) : tokenBefore(inputAta, state.inputTokenProgram!, state.inputMint)) : null;
  if (inputBefore !== null && inputBefore < requested) throw new Error("Input asset ATA balance insufficient");
  if (wsolAta && (input.useStateSnapshot ? BigInt(state.wsolBalance) : tokenBefore(wsolAta, TOKEN_PROGRAM_ID.toBase58(), NATIVE_SOL_MINT)) !== 0n) {
    throw new Error("Native SOL input already has WSOL ATA balance, please handle separately to avoid using existing WSOL");
  }
  const solBefore = input.useStateSnapshot ? state.solLamports : await connection.getBalance(wallet, "confirmed");
  if (state.inputKind === "native" && BigInt(solBefore) < requested + BigInt(MIN_SOL_LAMPORTS)) {
    throw new Error("Native SOL insufficient to pay input and reserved fees");
  }
  const intermediate = await transactionIntermediateAccounts(connection, transaction, wallet, keys.map(key => key.toBase58()));
  const addresses = [state.positionAccount, ...keys.map((key) => key.toBase58()), ...intermediate.accounts.map(account => account.address), wallet.toBase58()];
  const simulation = await withContextSlotRetry(() => connection.simulateTransaction(transaction, {
    sigVerify, commitment: "confirmed", minContextSlot: Math.max(state.slot, intermediate.slot), accounts: { encoding: "base64", addresses },
  }));
  if (simulation.value.err) {
    const logs = simulation.value.logs ?? [];
    const rejection = classifySimulationRejection({ dex: "raydium-clmm", err: simulation.value.err, logs, what: "add" });
    if (rejection) throw new DexError(rejection.code, rejection.message);
    throw new Error(`Complete swap + add simulation failed: ${JSON.stringify(simulation.value.err)}; ${logs.slice(-5).join(" | ") || "no logs"}`);
  }
  const simulated = simulation.value.accounts;
  verifyIntermediateAccounts(intermediate.accounts, addresses, simulated, wallet);
  const positionResult = simulated?.[0];
  const positionData = positionResult?.data[0];
  if (!positionResult || positionResult.owner !== state.programId || !positionData) throw new Error("Simulation did not read back selected position account");
  const position = decodeRaydiumPersonalPosition(Buffer.from(positionData, "base64"));
  if (position.nftMint !== state.positionMint || position.poolId !== state.poolId ||
    position.tickLower !== state.tickLower || position.tickUpper !== state.tickUpper ||
    BigInt(position.liquidity) - BigInt(state.liquidity) !== expectedLiquidity) {
    throw new Error("Simulated selected NFT liquidity increment mismatch");
  }
  const afterInfo = new Map(keys.map((key, index) => {
    const account = simulated?.[index + 1];
    if (!account) return [key.toBase58(), null] as const;
    const data = account.data[0];
    if (!data) throw new Error("Simulated token ATA data missing");
    return [key.toBase58(), { data: Buffer.from(data, "base64"), owner: new PublicKey(account.owner),
      lamports: account.lamports, executable: account.executable, rentEpoch: account.rentEpoch ?? 0 }] as const;
  }));
  const tokenAfter = (key: PublicKey, program: string, mint: string) =>
    decodeTokenAccount(afterInfo.get(key.toBase58()) ?? null, key, new PublicKey(program), wallet, new PublicKey(mint));
  if (tokenAfter(nftAta, state.nftProgram, state.positionMint) !== 1n) throw new Error("Simulated selected position NFT left wallet");
  const afterA = tokenAfter(ataA, state.programA, state.mintA);
  const afterB = tokenAfter(ataB, state.programB, state.mintB);
  const inputAfter = inputAta ? tokenAfter(inputAta, state.inputTokenProgram!, state.inputMint) : null;
  assertOriginalPoolAssetsUnspent({
    inputMint: state.inputMint, mintA: state.mintA, mintB: state.mintB,
    afterA, afterB, amountA, amountB,
  });
  const solResult = simulated?.[addresses.length - 1];
  if (!solResult) throw new Error("Simulation did not read back wallet SOL account");
  const solDebit = BigInt(solBefore) - BigInt(solResult.lamports);
  const maxSolDebit = (state.inputKind === "native" ? requested + 10_000_000n : 10_000_000n)
    + walletPriorityFeeAllowance(input.prepared, transaction);
  if (solDebit < 0n || solDebit > maxSolDebit || BigInt(solResult.lamports) < BigInt(MIN_SOL_LAMPORTS)) {
    throw new Error("Simulated SOL expenditure or remaining balance exceeds limit");
  }
  const spentInput = simulatedInputSpend({
    inputBefore, inputAfter, requested,
    inputMint: state.inputMint, mintA: state.mintA, mintB: state.mintB, solDebit,
  });
  return {
    unitsConsumed: simulation.value.unitsConsumed, endingLiquidity: position.liquidity.toString(),
    spentInput: spentInput?.toString() || null, solDebitLamports: solDebit.toString(),
    ...simulationTokenDust({
      afterA, afterB, amountA, amountB, inputKind: state.inputKind,
      inputMint: state.inputMint, mintA: state.mintA, mintB: state.mintB, requested,
    }),
  };
}

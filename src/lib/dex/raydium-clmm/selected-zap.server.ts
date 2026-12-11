import "@/lib/engine-host";
import { swapRouteInstructions, rejectUnselectedWalletTokenWrites, readSwapFeeConfig, wrapNativeSolInstructions, assertNoDirectFeeWalletInstructions } from "@sofinance/engine/swap";
import "server-only";

import { createHash } from "node:crypto";
import { buildSelectedAddInstruction } from "@/lib/selected-add-instruction";
import { createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, TransactionMessage, VersionedTransaction, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { NATIVE_SOL_MINT, QUOTE_TTL_MS } from "@sofinance/engine/ids";
import { compactAtaInstructions } from "@sofinance/engine/open-transaction";
import { readLookupTables, validateRouteTables } from "@sofinance/engine/transaction-helpers";
import { rpcConnection } from "@sofinance/engine/rpc";
import { type JupiterRouteConstraints } from "@sofinance/engine/jupiter-route-retry";
import { isJupiterNoRouteError, type BuildRoute } from "@sofinance/engine/swap/jupiter";
import type { JupiterRetryBudget } from "@sofinance/engine/jupiter/client";
import { getSelectedQuoteBundle } from "@/lib/selected-quote";
import { selectedNoRouteError } from "@/lib/selected-no-route";
import { withSelectedRouteRetries } from "@/lib/selected-route-retry";
import { simulateAndVerifySelectedTransaction } from "@/lib/selected-simulation";
import { raydiumAddReadOptions } from "./input-policy";
import { readSelectedPositionState, type PositionSelection, type SelectedPositionState } from "@sofinance/engine/protocols/raydium/flows/selected-state";
import { atomicComputeUnitLimitInstruction, exceedsTxSizeLimit, measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import { restampVersionedTransaction } from "@sofinance/engine/fresh-blockhash";
import { estimateFeeForMessage } from "@/lib/rpc-fee-estimate";

export async function buildAndSimulateSelectedZap(
  walletAddress: string, selection: PositionSelection, amount: string, floorBps: number,
  toleranceBps?: number, options?: { enforceResaleFloor?: boolean; signal?: AbortSignal; budget?: JupiterRetryBudget },
) {
  const connection = rpcConnection(undefined, { signal: options?.signal });
  const state = await readSelectedPositionState(walletAddress, selection, connection, false, raydiumAddReadOptions(selection));
  try {
    return await withSelectedRouteRetries((jupiter) => {
      options?.signal?.throwIfAborted();
      return buildAndSimulateSelectedZapOnce(walletAddress, selection, amount, floorBps, toleranceBps,
        jupiter, options?.enforceResaleFloor !== false, connection, state, options?.signal, options?.budget);
    });
  } catch (error) {
    if (isJupiterNoRouteError(error)) throw selectedNoRouteError(state);
    throw error;
  }
}

async function buildAndSimulateSelectedZapOnce(
  walletAddress: string, selection: PositionSelection, amount: string, floorBps: number,
  toleranceBps: number | undefined,
  jupiter: JupiterRouteConstraints, enforceResaleFloor: boolean, connection: Connection, state: SelectedPositionState, signal?: AbortSignal,
  budget?: JupiterRetryBudget,
) {
  const wallet = new PublicKey(walletAddress);
  const { quote, legs } = await getSelectedQuoteBundle(walletAddress, selection, amount, floorBps, toleranceBps, jupiter,
    { state, connection, signal, budget, buildTransactions: true, includeResale: enforceResaleFloor });
  if (enforceResaleFloor && !quote.passesFloor) throw new Error(quote.warning || "Conservative immediate resale ratio below selected threshold");
  if (Date.now() >= quote.expiresAt) throw new Error("Quote expired, please resimulate");
  const routes = legs.flatMap((item) => {
    if (!item.route) return [];
    if (!("swapInstruction" in item.route)) throw new Error("Swap route lacks transaction instructions");
    return [item.route as BuildRoute];
  });
  if (legs.length !== (state.rangeSide === "inside" ? 2 : 1) || legs.some((item) =>
    item.inputMint !== state.inputMint || ![state.mintA, state.mintB].includes(item.outputMint) ||
    item.route && (item.route.inputMint !== state.inputMint || item.route.outputMint !== item.outputMint ||
      BigInt(item.route.inAmount) !== item.spend - (item.feeInRoute ? 0n : item.feeAmount ?? 0n)))) throw new Error("Swap route does not match selected assets or position");
  const feeConfig = readSwapFeeConfig();
  const protocolFee = legs.reduce((sum, item) => sum + (item.feeAmount ?? 0n), 0n);
  if ((quote.feeAmount ?? "0") !== protocolFee.toString() || (quote.feeBps ?? 0) !== feeConfig.bps ||
    (quote.feeWallet ?? null) !== (feeConfig.wallet?.toBase58() ?? null))
    throw new Error("Quote protocol fee does not match configuration");
  // Every deposit (native SOL, USDC, stock tokens) pays its fee inside the
  // Jupiter swap legs (input-mint platform fee into the fee wallet's
  // pre-created ATA for that mint); never as our own transfer.
  if (legs.some(item => item.feeAmount > 0n && !item.feeInRoute))
    throw new Error("Protocol fee must be collected inside the Jupiter swap");
  const raydiumInstructions = [buildSelectedAddInstruction(state, quote, wallet)];
  const addInstructions = raydiumInstructions.filter((ix) => ix.programId.toBase58() === state.programId);
  const addDiscriminator = createHash("sha256").update("global:increase_liquidity_v2").digest().subarray(0, 8);
  const add = addInstructions[0];
  if (addInstructions.length !== 1 || !add || !add.data.subarray(0, 8).equals(addDiscriminator) ||
    add.keys[0]?.pubkey.toBase58() !== walletAddress || add.keys[2]?.pubkey.toBase58() !== state.poolId ||
    add.keys[4]?.pubkey.toBase58() !== state.positionAccount) {
    throw new Error("Raydium instruction is not increase_liquidity_v2 on selected position");
  }
  const routeInstructions = swapRouteInstructions(routes, wallet)
    .filter((ix) => !ix.programId.equals(ComputeBudgetProgram.programId));
  const nativeAta = state.inputKind === "native"
    ? getAssociatedTokenAddressSync(new PublicKey(NATIVE_SOL_MINT), wallet, false, TOKEN_PROGRAM_ID) : null;
  await rejectUnselectedWalletTokenWrites(connection, wallet, routeInstructions,
    [state.inputAccount, state.ataA, state.ataB, nativeAta?.toBase58()].filter((item): item is string => Boolean(item)));
  const routeKeys = routes.flatMap((route) => Object.keys(route.addressesByLookupTableAddress || {}).map((key) => new PublicKey(key)));
  const [routeTables, raydiumTable] = await Promise.all([
    readLookupTables(connection, routeKeys),
    connection.getAddressLookupTable(new PublicKey("AcL1Vo8oy1ULiavEcjSUcwfBSForXMudcZvDZy5nzJkU"), { commitment: "confirmed" }),
  ]);
  const raydiumTables = raydiumTable.value?.isActive() ? [raydiumTable.value] : [];
  validateRouteTables(routes, routeTables);
  // Wrap the full native SOL input once (including the fee) into the user's own
  // wSOL ATA; Jupiter routes are built without wrap/close and take the fee.
  const wrapInstructions = nativeAta ? wrapNativeSolInstructions(wallet, BigInt(quote.requested)) : [];
  const wrappedAta = nativeAta?.toBase58() ?? null;
  const createAtaInstructions = [
    ...(state.ataAExists || wrappedAta === state.ataA ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, new PublicKey(state.ataA), wallet,
      new PublicKey(state.mintA), new PublicKey(state.programA))]),
    ...(state.ataBExists || wrappedAta === state.ataB ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, new PublicKey(state.ataB), wallet,
      new PublicKey(state.mintB), new PublicKey(state.programB))]),
  ];
  // Close the wSOL account after the add (it held no wSOL before: checked in the quote and the simulation), so a SOL
  // pool's kept-side remainder and the account rent come back as SOL too.
  const cleanupInstructions = nativeAta ? [createCloseAccountInstruction(nativeAta, wallet, wallet)] : [];
  const tables = [...new Map([...routeTables, ...raydiumTables]
    .map((table) => [table.key.toBase58(), table])).values()];
  const { blockhash: simulationBlockhash } = await connection.getLatestBlockhash("confirmed");
  const baseInstructions = await compactAtaInstructions(connection, [atomicComputeUnitLimitInstruction(),
    ...wrapInstructions, ...routeInstructions, ...createAtaInstructions, ...raydiumInstructions, ...cleanupInstructions]);
  assertNoDirectFeeWalletInstructions(baseInstructions, feeConfig.wallet);
  const compile = (instructions: TransactionInstruction[]) => new VersionedTransaction(new TransactionMessage({
    payerKey: wallet, recentBlockhash: simulationBlockhash, instructions,
  }).compileToV0Message(tables));
  try { if (exceedsTxSizeLimit(compile(baseInstructions).serialize().length)) throw new RangeError(); }
  catch { throw new Error("Complete swap + add transaction exceeds 1,232 byte limit, please select simpler route or other asset"); }
  signal?.throwIfAborted();
  const transaction = compile(baseInstructions);
  try {
    if (exceedsTxSizeLimit(transaction.serialize().length)) throw new RangeError("encoding overruns Uint8Array");
  } catch (error) {
    if (error instanceof RangeError || error instanceof Error && error.message.includes("encoding overruns Uint8Array")) {
      throw new Error("Complete swap + add transaction exceeds 1,232 byte limit, please select simpler route or other asset");
    }
    throw error;
  }
  // web3.js allocates a 1,232-byte buffer while serializing a v0 message.
  // Oversized messages throw before a later size comparison can run.
  let sizeBytes: number;
  try {
    sizeBytes = transaction.serialize().length;
  } catch (error) {
    if (error instanceof RangeError ||
      error instanceof Error && error.message.includes("encoding overruns Uint8Array")) {
      throw new Error("Complete swap + add transaction exceeds 1,232 byte limit, please select simpler route or other asset");
    }
    throw error;
  }
  if (exceedsTxSizeLimit(sizeBytes)) throw new Error(`Complete swap + add transaction ${sizeBytes} bytes, exceeds 1,232 byte limit`);
  if (Date.now() >= quote.expiresAt) throw new Error("Quote expired while constructing transaction, please resimulate");
  const verified = await simulateAndVerifySelectedTransaction({
    connection, transaction, wallet, state, requested: BigInt(quote.requested),
    expectedLiquidity: BigInt(quote.liquidity), sigVerify: false, useStateSnapshot: true,
  });
  // Simulated with the 1.4M ceiling; ship the measured limit (same as open) so a wallet-added
  // priority fee, priced per requested CU, stays small. The fresh blockhash is fetched after
  // simulation so the wallet gets the full validity window. Broadcast re-simulates the signed
  // message, so a too-tight limit is rejected there instead of failing on-chain.
  const latest = await connection.getLatestBlockhash("confirmed");
  const { blockhash, lastValidBlockHeight } = latest;
  const shipped = restampVersionedTransaction(transaction, blockhash, tables,
    { computeUnitLimit: measuredComputeUnitLimit(verified.unitsConsumed ?? 0) });
  assertNoDirectFeeWalletInstructions(TransactionMessage.decompile(shipped.message, { addressLookupTableAccounts: tables }).instructions,
    feeConfig.wallet);
  const shippedBytes = shipped.serialize().length;
  if (exceedsTxSizeLimit(shippedBytes)) throw new Error(`Complete swap + add transaction ${shippedBytes} bytes, exceeds 1,232 byte limit`);
  const fee = await estimateFeeForMessage(connection, shipped.message);
  const timestamp = Date.now();
  const summary = {
    simulated: true, quote, sizeBytes: shippedBytes, unitsConsumed: verified.unitsConsumed,
    feeLamports: fee, lastValidBlockHeight, blockhash,
    positionMint: state.positionMint, positionAccount: state.positionAccount, poolId: state.poolId,
    inputMint: state.inputMint, inputKind: state.inputKind, startingLiquidity: state.liquidity,
    startingBalances: state.balances, simulatedEndingLiquidity: verified.endingLiquidity,
    simulatedInputSpent: verified.spentInput, simulatedDustA: verified.dustA,
    simulatedDustB: verified.dustB, simulatedSolDebitLamports: verified.solDebitLamports,
    simulatedAt: timestamp, expiresAt: timestamp + QUOTE_TTL_MS,
  };
  return { summary, transaction: shipped };
}

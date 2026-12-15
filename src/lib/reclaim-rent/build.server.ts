import "@/lib/engine-host";
import "server-only";

import { unpackAccount } from "@solana/spl-token";
import { PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, type Connection } from "@solana/web3.js";
import { createPermit } from "@sofinance/engine/auth/permit";
import { restampVersionedTransaction, stampPreparedBlockhash } from "@sofinance/engine/fresh-blockhash";
import { withContextSlotRetry } from "@sofinance/engine/rpc/context-slot";
import { SOLANA_TX_SIZE_LIMIT, isSingleWalletSignedTransaction } from "@sofinance/engine/transaction-limits";
import { walletPriorityFeeAllowance } from "@sofinance/engine/wallet-priority-fee";
import nacl from "tweetnacl";
import { CLEANUP_BUDGET_SIZE_PROBE, cleanupBudgetInstructions, cleanupComputeUnitLimit, cleanupComputeUnitPrice, feeIncludingComputeBudget,
  recentPrioritizationSamples, uncoveredComputeBudgetLamports, type CleanupComputeBudget } from "@/lib/cleanup-priority-fee";
import { estimateFeeForMessage } from "@/lib/rpc-fee-estimate";
import { packReclaimBatches, reclaimInstructions, type PositionCloser } from "./instructions";
import { isSweep, type ReclaimItem } from "./model";
import { dexRegistry } from "@/lib/dex";
import { scanReclaimable } from "./scan.server";
import type { ReclaimSummary } from "./types";

const permit = createPermit("sofinance:reclaim-rent:v1");
export const issueReclaimPermit = permit.issue;
export const verifyReclaimPermit = permit.verify;

export const MAX_RECLAIM_ITEMS = 64;
const MAX_FEE_LAMPORTS = 10_000_000;

function transactionFor(wallet: string, items: readonly ReclaimItem[], blockhash: string, budget: CleanupComputeBudget | null, close: PositionCloser) {
  return new VersionedTransaction(new TransactionMessage({ payerKey: new PublicKey(wallet), recentBlockhash: blockhash,
    instructions: [...(budget ? cleanupBudgetInstructions(budget) : []), ...reclaimInstructions(new PublicKey(wallet), items, close)] }).compileToV0Message());
}
function fits(transaction: VersionedTransaction) {
  try { return transaction.serialize().length <= SOLANA_TX_SIZE_LIMIT; } catch { return false; }
}
async function probeUnits(connection: Connection, transaction: VersionedTransaction): Promise<number | undefined> {
  try {
    const result = await connection.simulateTransaction(transaction, { sigVerify: false, commitment: "confirmed" });
    return result.value.err ? undefined : result.value.unitsConsumed;
  } catch { return undefined; }
}
const closedAccount = (account: { lamports: number; data: unknown; owner: string; executable?: boolean } | null) =>
  account === null || account.lamports === 0 && account.owner === SystemProgram.programId.toBase58() && (account.data as string[])[0] === "";

class SnapshotChanged extends Error {}

/**
 * Re-reads what the summary approved (it must be unchanged), simulates `transaction`, and checks the effects: every
 * required account is closed, every swept balance arrives in the main account in full, and the wallet's SOL rises by
 * the rent of what closed, less the network fee and any new main account's rent. Nothing else moves.
 */
export async function simulateAndVerifyReclaim(input: { connection: Connection; transaction: VersionedTransaction; summary: ReclaimSummary;
  sigVerify: boolean; prepared?: VersionedTransaction }) {
  try { return await verifySnapshot(input); }
  catch (error) {
    // An unrelated transaction may have touched a destination between the read and the simulation: validate once more.
    if (!(error instanceof SnapshotChanged)) throw error;
    return verifySnapshot(input);
  }
}

async function verifySnapshot({ connection, transaction, summary, sigVerify, prepared }: Parameters<typeof simulateAndVerifyReclaim>[0]) {
  const wallet = new PublicKey(summary.wallet);
  const closes = summary.items.flatMap((item) => item.closes);
  const sweeps = summary.items.filter(isSweep);
  const destinations = [...new Set(sweeps.map((item) => item.destination))];
  const addresses = [...closes.map((close) => close.address), ...destinations, summary.wallet];
  const snapshot = await connection.getMultipleAccountsInfoAndContext(addresses.map((address) => new PublicKey(address)), "confirmed");
  const before = snapshot.value;
  if (before.length !== addresses.length || !before.at(-1)) throw new Error("Reclaim missing wallet readback");
  closes.forEach((close, index) => {
    const info = before[index];
    if (!info && close.required || info && info.lamports !== close.lamports) throw new Error("Account changed since it was listed; scan again");
  });
  sweeps.forEach((item) => {
    const info = before[closes.findIndex((close) => close.address === item.address)];
    if (!info || unpackAccount(new PublicKey(item.address), info, new PublicKey(item.program)).amount !== BigInt(item.amount)) throw new Error("Balance changed since it was listed; scan again");
  });
  const result = await withContextSlotRetry(() => connection.simulateTransaction(transaction, { sigVerify, commitment: "confirmed",
    minContextSlot: snapshot.context.slot, accounts: { encoding: "base64", addresses } }));
  if (result.value.err) throw new Error("Reclaim simulation failed");
  const after = result.value.accounts;
  if (!after || after.length !== addresses.length) throw new Error("Reclaim simulation missing account readback");
  closes.forEach((close, index) => { if (close.required && !closedAccount(after[index]!)) throw new Error("Simulation did not close an account"); });
  let newRent = 0n;
  destinations.forEach((destination, index) => {
    const mine = sweeps.filter((item) => item.destination === destination);
    const priorInfo = before[closes.length + index], next = after[closes.length + index];
    if (!next?.data[0]) throw new Error("Reclaim simulation missing destination account");
    const program = new PublicKey(mine[0]!.program);
    const key = new PublicKey(destination);
    const decode = (info: { data: Buffer; lamports: number; owner: PublicKey }) => unpackAccount(key, { ...info, executable: false, rentEpoch: 0 }, program);
    const received = decode({ lamports: next.lamports, owner: new PublicKey(next.owner), data: Buffer.from(next.data[0], "base64") });
    const prior = priorInfo ? decode(priorInfo) : null;
    if (!received.owner.equals(wallet) || received.mint.toBase58() !== mine[0]!.mint || received.isFrozen) throw new Error("Reclaim destination owner or mint mismatch");
    const expected = mine.reduce((sum, item) => sum + BigInt(item.amount), 0n);
    if (received.amount - (prior?.amount ?? 0n) !== expected) {
      if (result.context.slot > snapshot.context.slot) throw new SnapshotChanged("Destination balance changed between snapshot and simulation");
      throw new Error("Reclaim destination balance mismatch");
    }
    const debit = BigInt(next.lamports) - BigInt(priorInfo?.lamports ?? 0);
    if (debit < 0n || priorInfo && debit !== 0n) throw new Error("Reclaim destination rent mismatch");
    newRent += debit;
  });
  const walletBefore = BigInt(before.at(-1)!.lamports), walletAfter = after.at(-1);
  if (!walletAfter || walletAfter.owner !== SystemProgram.programId.toBase58()) throw new Error("Reclaim wallet readback mismatch");
  const required = closes.filter((close) => close.required).reduce((sum, close) => sum + BigInt(close.lamports), 0n);
  const optional = closes.filter((close) => !close.required).reduce((sum, close) => sum + BigInt(close.lamports), 0n);
  const fee = BigInt(summary.feeLamports);
  const allowance = walletPriorityFeeAllowance(prepared, transaction) + uncoveredComputeBudgetLamports(summary.feeLamports, transaction);
  const high = walletBefore + required + optional - newRent - fee, low = walletBefore + required - newRent - fee - allowance;
  const actual = BigInt(walletAfter.lamports);
  if (actual > high || actual < low) {
    if (result.context.slot > snapshot.context.slot) throw new SnapshotChanged("Wallet balance changed between snapshot and simulation");
    throw new Error("Reclaim rent or fee mismatch");
  }
  return { unitsConsumed: result.value.unitsConsumed };
}

async function prepareGroup(connection: Connection, wallet: string, group: readonly ReclaimItem[], blockhash: { blockhash: string; lastValidBlockHeight: number },
  samples: number[], close: PositionCloser) {
  const units = cleanupComputeUnitLimit(await probeUnits(connection, transactionFor(wallet, group, blockhash.blockhash, null, close)), group.length);
  const transaction = transactionFor(wallet, group, blockhash.blockhash, { units, microLamports: cleanupComputeUnitPrice(samples, units) }, close);
  const feeLamports = feeIncludingComputeBudget(await estimateFeeForMessage(connection, transaction.message, "confirmed", { emptyError: "Unable to estimate reclaim fee" }), transaction);
  if (feeLamports > MAX_FEE_LAMPORTS) throw new Error("Unable to estimate reclaim fee");
  const summary: ReclaimSummary = { operation: "reclaim", wallet, items: [...group], feeLamports, sizeBytes: transaction.serialize().length, ...stampPreparedBlockhash(blockhash) };
  summary.unitsConsumed = (await simulateAndVerifyReclaim({ connection, transaction, summary, sigVerify: false })).unitsConsumed;
  return { summary, transaction };
}

/**
 * Builds the reclaim transactions for the selected account ids from a fresh scan (the client never sends account
 * data). Selected ids that are no longer reclaimable come back in `gone`. A group that fails simulation is retried one
 * item at a time; an item that still fails comes back in `failed` and the rest go ahead.
 */
export async function buildReclaimBatch(connection: Connection, wallet: string, ids: readonly string[]) {
  const scan = await scanReclaimable(connection, wallet);
  const byId = new Map(scan.items.map((item) => [item.id, item]));
  const selected = [...new Set(ids)].flatMap((id) => byId.has(id) ? [byId.get(id)!] : []);
  const gone = [...new Set(ids)].filter((id) => !byId.has(id));
  if (!selected.length) return { wallet, gone, failed: [] as string[], transactions: [] };
  // Each venue builds its own close instruction (async, lazy); the packing and simulation below only look them up.
  const closers = new Map(await Promise.all(selected.flatMap((item) => item.kind === "close-position" ? [dexRegistry.closeEmptyPosition(new PublicKey(wallet), item).then((instruction) => [item.id, instruction] as const)] : [])));
  const close: PositionCloser = (_wallet, item) => closers.get(item.id)!;
  const probe = await connection.getLatestBlockhash("confirmed");
  const { groups, unfit } = packReclaimBatches(selected, (group) => fits(transactionFor(wallet, group, probe.blockhash, CLEANUP_BUDGET_SIZE_PROBE, close)));
  const samples = await recentPrioritizationSamples(connection);
  const failed: string[] = unfit.map((item) => item.id), prepared: Awaited<ReturnType<typeof prepareGroup>>[] = [];
  const attempt = async (group: readonly ReclaimItem[]) => { try { prepared.push(await prepareGroup(connection, wallet, group, probe, samples, close)); return true; } catch { return false; } };
  for (const group of groups) {
    if (await attempt(group)) continue;
    if (group.length === 1) { failed.push(group[0]!.id); continue; }
    for (const item of group) if (!await attempt([item])) failed.push(item.id);
  }
  // One shared, fresh blockhash so a single wallet approval has the whole validity window.
  const latest = await connection.getLatestBlockhash("confirmed");
  return { wallet, gone, failed, transactions: prepared.map(({ summary, transaction }) => ({
    summary: { ...summary, ...stampPreparedBlockhash(latest) }, transaction: restampVersionedTransaction(transaction, latest.blockhash) })) };
}

export function validReclaimSignature(transaction: VersionedTransaction, wallet: string) {
  return isSingleWalletSignedTransaction(transaction, wallet) && nacl.sign.detached.verify(transaction.message.serialize(), transaction.signatures[0]!, new PublicKey(wallet).toBytes());
}


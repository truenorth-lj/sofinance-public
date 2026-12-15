import { createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, createTransferCheckedInstruction } from "@solana/spl-token";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { isSweep, type ReclaimItem, type ReclaimPositionItem, type ReclaimTokenItem } from "./model";

/** Moves the balance (sweeps only) and closes the account. The rent always goes back to the wallet. */
function tokenInstructions(wallet: PublicKey, item: ReclaimTokenItem, created: Set<string>): TransactionInstruction[] {
  const source = new PublicKey(item.address), program = new PublicKey(item.program), instructions: TransactionInstruction[] = [];
  if (isSweep(item)) {
    const mint = new PublicKey(item.mint), destination = new PublicKey(item.destination);
    if (item.createDestination && !created.has(item.destination)) {
      instructions.push(createAssociatedTokenAccountIdempotentInstruction(wallet, destination, wallet, mint, program));
      created.add(item.destination);
    }
    instructions.push(createTransferCheckedInstruction(source, mint, destination, wallet, BigInt(item.amount), item.decimals, [], program));
  }
  instructions.push(createCloseAccountInstruction(source, wallet, wallet, [], program));
  return instructions;
}

/** Builds the venue's instruction that closes one empty position (`positionCloseInstruction` from `@/lib/dex`). */
export type PositionCloser = (wallet: PublicKey, item: ReclaimPositionItem) => TransactionInstruction;

/** The instructions for `items`, in order. A destination account shared by several sweeps is created once. */
export function reclaimInstructions(wallet: PublicKey, items: readonly ReclaimItem[], closePosition: PositionCloser): TransactionInstruction[] {
  const created = new Set<string>();
  return items.flatMap((item) => item.kind === "close-position" ? [closePosition(wallet, item)] : tokenInstructions(wallet, item, created));
}

/**
 * Packs `items` into as few transactions as fit, in order. `fits` says whether a group is within the packet limit.
 * An item that does not fit alone comes back in `unfit`.
 */
export function packReclaimBatches(items: readonly ReclaimItem[], fits: (group: readonly ReclaimItem[]) => boolean) {
  const groups: ReclaimItem[][] = [], unfit: ReclaimItem[] = [];
  let current: ReclaimItem[] = [];
  for (const item of items) {
    if (!fits([item])) { unfit.push(item); continue; }
    if (!fits([...current, item])) { groups.push(current); current = []; }
    current.push(item);
  }
  if (current.length) groups.push(current);
  return { groups, unfit };
}

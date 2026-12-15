import type { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import type { ReclaimPositionItem } from "@/lib/reclaim-rent/model";

/** A position NFT the wallet holds (one token, no decimals) and what its accounts cost in rent. */
export type ReclaimNft = { mint: string; account: string; program: string; accountLamports: number; mintLamports: number };

export type EmptyPositionsInput = { connection: Connection; wallet: PublicKey; nfts: readonly ReclaimNft[] };
export type EmptyPositionsResult = { items: ReclaimPositionItem[]; incomplete: boolean };

/**
 * A venue's part of Reclaim rent: which of the wallet's positions hold nothing (no liquidity, no fees or rewards owed),
 * and the instruction that closes one. A position with anything left in it is never listed.
 */
export type NativeEmptyPositions = {
  findEmpty: (input: EmptyPositionsInput) => Promise<EmptyPositionsResult>;
  closeInstruction: (wallet: PublicKey, item: ReclaimPositionItem) => Promise<TransactionInstruction>;
};

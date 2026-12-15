import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { RAYDIUM_CLMM_PROGRAM_ID } from "@sofinance/engine/ids";
import { raydiumClosePositionInstruction } from "@sofinance/engine/protocols/raydium/flows/lp-exit-instructions";
import type { ReclaimPositionItem } from "@/lib/reclaim-rent/model";
import { findEmptyClmmPositions } from "../reclaim-clmm";
import type { EmptyPositionsInput, EmptyPositionsResult } from "../reclaim-types";

/** Raydium CLMM: personal positions with nothing in them. */
export async function findEmptyRaydiumPositions(input: EmptyPositionsInput): Promise<EmptyPositionsResult> {
  return { items: await findEmptyClmmPositions(input, "raydium-clmm", RAYDIUM_CLMM_PROGRAM_ID), incomplete: false };
}

export async function raydiumCloseEmptyPosition(wallet: PublicKey, item: ReclaimPositionItem): Promise<TransactionInstruction> {
  const need = (value: string | undefined, what: string) => { if (!value) throw new Error("Position item is missing " + what); return new PublicKey(value); };
  return raydiumClosePositionInstruction({ owner: wallet, nftMint: need(item.nftMint, "nftMint"), nftKey: need(item.nftAccount, "nftAccount"),
    positionKey: new PublicKey(item.positionAddress), nftProgram: need(item.nftProgram, "nftProgram"), poolId: need(item.poolId, "poolId") });
}

import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { byrealClosePositionInstruction } from "@sofinance/engine/protocols/byreal/instructions";
import type { ReclaimPositionItem } from "@/lib/reclaim-rent/model";
import { findEmptyClmmPositions } from "../reclaim-clmm";
import type { EmptyPositionsInput, EmptyPositionsResult } from "../reclaim-types";

/** Byreal CLMM (a Raydium CLMM fork): personal positions with nothing in them. */
export async function findEmptyByrealPositions(input: EmptyPositionsInput): Promise<EmptyPositionsResult> {
  return { items: await findEmptyClmmPositions(input, "byreal-clmm", new PublicKey(BYREAL_CLMM_PROGRAM_ID)), incomplete: false };
}

export async function byrealCloseEmptyPosition(wallet: PublicKey, item: ReclaimPositionItem): Promise<TransactionInstruction> {
  const need = (value: string | undefined, what: string) => { if (!value) throw new Error("Position item is missing " + what); return new PublicKey(value); };
  return byrealClosePositionInstruction({ owner: wallet, nftMint: need(item.nftMint, "nftMint"), nftAccount: need(item.nftAccount, "nftAccount"),
    nftTokenProgram: need(item.nftProgram, "nftProgram") });
}

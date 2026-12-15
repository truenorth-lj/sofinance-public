import type { PublicKey } from "@solana/web3.js";
import type { ClosedAccount, ReclaimPositionItem } from "@/lib/reclaim-rent/model";
import type { ReclaimNft } from "./reclaim-types";
import type { DexId } from "./types";

/**
 * The Reclaim rent item for one empty position. Its rent is the position account's and, for an NFT position, the NFT's token
 * account; the NFT mint is listed but not counted, since a venue may keep it open.
 */
export function reclaimPositionItem(input: { dex: DexId; position: PublicKey; lamports: number; nft?: ReclaimNft; poolId?: string }): ReclaimPositionItem {
  const { dex, position, lamports, nft, poolId } = input;
  const closes: ClosedAccount[] = [{ address: position.toBase58(), lamports, required: true }];
  if (nft) closes.push({ address: nft.account, lamports: nft.accountLamports, required: true }, { address: nft.mint, lamports: nft.mintLamports, required: false });
  return { id: position.toBase58(), kind: "close-position", dex, positionAddress: position.toBase58(), closes, defaultSelected: true,
    rentLamports: closes.filter((close) => close.required).reduce((sum, close) => sum + close.lamports, 0),
    ...(nft ? { nftMint: nft.mint, nftAccount: nft.account, nftProgram: nft.program } : {}), ...(poolId ? { poolId } : {}) };
}

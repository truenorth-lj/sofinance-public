import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "@sofinance/engine/protocols/orca/constants";
import { orcaClosePositionWithTokenExtensionsInstruction, orcaPositionPda, orcaPositionTokenAccount } from "@sofinance/engine/protocols/orca/instructions";
import { isOrcaPositionAccount } from "@sofinance/engine/protocols/orca/position";
import type { ReclaimPositionItem } from "@/lib/reclaim-rent/model";
import { multipleAccounts } from "@/lib/reclaim-rent/rpc";
import { reclaimPositionItem } from "../reclaim-position-item";
import type { EmptyPositionsInput, EmptyPositionsResult } from "../reclaim-types";

const ORCA = { liquidity: 72, feeOwedA: 112, feeOwedB: 136, rewardOwed: [160, 184, 208] } as const;

const u64 = (data: Uint8Array, offset: number) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).readBigUInt64LE(offset);
const u128 = (data: Uint8Array, offset: number) => u64(data, offset) | (u64(data, offset + 8) << 64n);

/** An Orca Whirlpool position is empty when it has no liquidity, no fees owed and no rewards owed. */
export function orcaPositionEmptiness(data: Uint8Array): { empty: boolean } | null {
  if (!isOrcaPositionAccount(data)) return null;
  const owed = [ORCA.feeOwedA, ORCA.feeOwedB, ...ORCA.rewardOwed].some((offset) => u64(data, offset) !== 0n);
  return { empty: u128(data, ORCA.liquidity) === 0n && !owed };
}

export async function findEmptyOrcaPositions({ connection, wallet, nfts }: EmptyPositionsInput): Promise<EmptyPositionsResult> {
  const candidates = nfts.map((nft) => ({ nft, mint: new PublicKey(nft.mint) })).map((entry) => ({ ...entry, position: orcaPositionPda(entry.mint) }));
  const infos = await multipleAccounts(connection, candidates.map(({ position }) => position));
  const program = new PublicKey(ORCA_WHIRLPOOL_PROGRAM_ID);
  const items = candidates.flatMap(({ nft, mint, position }, index) => {
    const info = infos[index];
    if (!info || !info.owner.equals(program) || !orcaPositionEmptiness(info.data)?.empty) return [];
    // The close instruction derives the NFT account itself: only the standard Token-2022 account qualifies.
    return nft.account === orcaPositionTokenAccount(mint, wallet).toBase58() ? [reclaimPositionItem({ dex: "orca-whirlpool", position, lamports: info.lamports, nft })] : [];
  });
  return { items, incomplete: false };
}

export async function orcaCloseEmptyPosition(wallet: PublicKey, item: ReclaimPositionItem): Promise<TransactionInstruction> {
  if (!item.nftMint) throw new Error("Position item is missing nftMint");
  return orcaClosePositionWithTokenExtensionsInstruction({ positionAuthority: wallet, receiver: wallet, positionMint: new PublicKey(item.nftMint) });
}

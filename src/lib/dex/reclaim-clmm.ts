import { PublicKey } from "@solana/web3.js";
import { multipleAccounts } from "@/lib/reclaim-rent/rpc";
import type { ReclaimPositionItem } from "@/lib/reclaim-rent/model";
import { reclaimPositionItem } from "./reclaim-position-item";
import type { EmptyPositionsInput } from "./reclaim-types";
import type { DexId } from "./types";

/** `PersonalPositionState` of Raydium CLMM and its fork Byreal (same layout), discriminator included. */
export const CLMM_PERSONAL_POSITION_LEN = 281;
const OFFSETS = { nftMint: 9, poolId: 41, liquidity: 81, feesOwed0: 129, feesOwed1: 137, rewards: 145 } as const;

const u64 = (data: Uint8Array, offset: number) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).readBigUInt64LE(offset);
const u128 = (data: Uint8Array, offset: number) => u64(data, offset) | (u64(data, offset + 8) << 64n);
const key = (data: Uint8Array, offset: number) => new PublicKey(data.subarray(offset, offset + 32)).toBase58();

/** A CLMM personal position is empty when it has no liquidity, no fees owed and no rewards owed. */
export function clmmPositionEmptiness(data: Uint8Array): { empty: boolean; nftMint: string; poolId: string } | null {
  if (data.length !== CLMM_PERSONAL_POSITION_LEN) return null;
  const rewardsOwed = [0, 1, 2].some((index) => u64(data, OFFSETS.rewards + index * 24 + 16) !== 0n);
  return { nftMint: key(data, OFFSETS.nftMint), poolId: key(data, OFFSETS.poolId),
    empty: u128(data, OFFSETS.liquidity) === 0n && u64(data, OFFSETS.feesOwed0) === 0n && u64(data, OFFSETS.feesOwed1) === 0n && !rewardsOwed };
}

/** The wallet's empty personal positions under one CLMM program: one PDA per NFT it holds, kept only if the program owns it and it records that NFT. */
export async function findEmptyClmmPositions({ connection, nfts }: EmptyPositionsInput, dex: DexId, program: PublicKey): Promise<ReclaimPositionItem[]> {
  const candidates = nfts.map((nft) => ({ nft, position: PublicKey.findProgramAddressSync([Buffer.from("position"), new PublicKey(nft.mint).toBuffer()], program)[0] }));
  const infos = await multipleAccounts(connection, candidates.map(({ position }) => position));
  return candidates.flatMap(({ nft, position }, index) => {
    const info = infos[index];
    if (!info || !info.owner.equals(program)) return [];
    const state = clmmPositionEmptiness(info.data);
    return state?.empty && state.nftMint === nft.mint ? [reclaimPositionItem({ dex, position, lamports: info.lamports, nft, poolId: state.poolId })] : [];
  });
}

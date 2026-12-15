import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import bs58 from "bs58";
import { METEORA_DLMM_PROGRAM_ID } from "@sofinance/engine/protocols/meteora/constants";
import { meteoraClosePosition2Instruction } from "@sofinance/engine/protocols/meteora/open";
import { decodeMeteoraPosition, isMeteoraPositionAccount, METEORA_POSITION_BASE_BINS, METEORA_POSITION_BASE_LEN, METEORA_POSITION_OWNER_OFFSET,
  METEORA_POSITION_V2_DISCRIMINATOR } from "@sofinance/engine/protocols/meteora/position";
import type { ReclaimPositionItem } from "@/lib/reclaim-rent/model";
import { reclaimPositionItem } from "../reclaim-position-item";
import type { EmptyPositionsInput, EmptyPositionsResult } from "../reclaim-types";

const REWARD_INFOS_OFFSET = 1192;
const REWARD_INFO_LEN = 48;

const u64 = (data: Uint8Array, offset: number) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).readBigUInt64LE(offset);

/**
 * A Meteora DLMM position is empty when no bin holds shares and no fee or reward is pending. Only the base-size account
 * (70 bins) is read; a widened position is left alone.
 */
export function meteoraPositionEmptiness(data: Uint8Array): { empty: boolean } | null {
  if (!isMeteoraPositionAccount(data) || data.length !== METEORA_POSITION_BASE_LEN) return null;
  let position;
  try { position = decodeMeteoraPosition(data); } catch { return null; }
  if (position.bins.length > METEORA_POSITION_BASE_BINS) return null;
  const rewardsPending = Array.from({ length: METEORA_POSITION_BASE_BINS }, (_, bin) => REWARD_INFOS_OFFSET + bin * REWARD_INFO_LEN)
    .some((offset) => u64(data, offset + 32) !== 0n || u64(data, offset + 40) !== 0n);
  const claimable = position.bins.some((bin) => bin.liquidityShare !== 0n || bin.feeXPending !== 0n || bin.feeYPending !== 0n);
  return { empty: !claimable && !rewardsPending };
}

/** Meteora positions have no NFT: they are found by owner with a program-account filter. */
export async function findEmptyMeteoraPositions({ connection, wallet }: EmptyPositionsInput): Promise<EmptyPositionsResult> {
  try {
    const found = await connection.getProgramAccounts(new PublicKey(METEORA_DLMM_PROGRAM_ID), { commitment: "confirmed", filters: [
      { dataSize: METEORA_POSITION_BASE_LEN },
      { memcmp: { offset: 0, bytes: bs58.encode(Buffer.from(METEORA_POSITION_V2_DISCRIMINATOR, "hex")) } },
      { memcmp: { offset: METEORA_POSITION_OWNER_OFFSET, bytes: wallet.toBase58() } }] });
    return { items: found.filter(({ account }) => meteoraPositionEmptiness(account.data)?.empty)
      .map(({ pubkey, account }) => reclaimPositionItem({ dex: "meteora-dlmm", position: pubkey, lamports: account.lamports })), incomplete: false };
  } catch { return { items: [], incomplete: true }; }
}

export async function meteoraCloseEmptyPosition(wallet: PublicKey, item: ReclaimPositionItem): Promise<TransactionInstruction> {
  return meteoraClosePosition2Instruction({ position: new PublicKey(item.positionAddress), sender: wallet, rentReceiver: wallet });
}

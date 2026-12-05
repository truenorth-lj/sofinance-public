import "@/lib/engine-host";
import "server-only";

import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { PublicKey, type Connection } from "@solana/web3.js";
import { byrealAmountsForLiquidity, byrealRangeSide } from "@sofinance/engine/protocols/byreal/amounts";
import { BYREAL_ALLOWLISTED_POOLS, BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPersonalPosition, isByrealPersonalPosition, type ByrealPersonalPosition } from "@sofinance/engine/protocols/byreal/layout";
import { byrealPersonalPositionPda } from "@sofinance/engine/protocols/byreal/pda";
import { rpcConnection } from "@sofinance/engine/rpc";
import { publicKey } from "../solana-step.server";

export type ByrealPositionRow = {
  positionMint: string;
  positionAccount: string;
  position: ByrealPersonalPosition;
};

const LISTED = new Set<string>(BYREAL_ALLOWLISTED_POOLS.map((pool) => pool.poolAddress));
/** `getMultipleAccountsInfo` rejects requests above this size. */
const ACCOUNT_BATCH = 100;

async function accountsInBatches(connection: Connection, keys: PublicKey[]) {
  const out: Awaited<ReturnType<Connection["getMultipleAccountsInfo"]>> = [];
  for (let start = 0; start < keys.length; start += ACCOUNT_BATCH) {
    out.push(...await connection.getMultipleAccountsInfo(keys.slice(start, start + ACCOUNT_BATCH), "confirmed"));
  }
  return out;
}

/** Position NFTs in `owner`'s wallet whose personal-position account is one of the listed Byreal pools. */
export async function listByrealPositions(owner: string, connection: Connection = rpcConnection()): Promise<ByrealPositionRow[]> {
  const wallet = publicKey(owner, "wallet");
  const programs = [TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID];
  const accounts = (await Promise.all(programs.map((program) => connection.getTokenAccountsByOwner(wallet, { programId: program }, "confirmed")))).flatMap((page) => page.value);
  const candidates = accounts.flatMap((entry) => {
    try {
      const unpacked = unpackAccount(entry.pubkey, entry.account, entry.account.owner);
      if (unpacked.amount !== 1n) return [];
      return [{ mint: unpacked.mint }];
    } catch {
      return [];
    }
  });
  if (!candidates.length) return [];
  const pdas = candidates.map((item) => byrealPersonalPositionPda(item.mint));
  const infos = await accountsInBatches(connection, pdas);
  const rows: ByrealPositionRow[] = [];
  infos.forEach((info, index) => {
    if (!info || info.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID || !isByrealPersonalPosition(info.data)) return;
    const position = decodeByrealPersonalPosition(info.data);
    if (!LISTED.has(position.poolId) || position.nftMint !== candidates[index]!.mint.toBase58()) return;
    rows.push({ positionMint: position.nftMint, positionAccount: pdas[index]!.toBase58(), position });
  });
  rows.sort((a, b) => a.positionMint.localeCompare(b.positionMint));
  return rows;
}

export function byrealPositionAmounts(position: ByrealPersonalPosition, sqrtPriceX64: bigint) {
  return byrealAmountsForLiquidity(position.liquidity, sqrtPriceX64, position.tickLower, position.tickUpper, false);
}

export function byrealPositionSide(position: ByrealPersonalPosition, sqrtPriceX64: bigint) {
  return byrealRangeSide(sqrtPriceX64, position.tickLower, position.tickUpper);
}

export function byrealPortfolioAccountKeys(nativeIds: readonly string[]): string[] {
  return nativeIds.map((id) => {
    try {
      return byrealPersonalPositionPda(new PublicKey(id)).toBase58();
    } catch {
      return id;
    }
  });
}

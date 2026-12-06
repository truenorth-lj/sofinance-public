import "@/lib/engine-host";
import "server-only";

import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { PublicKey, type Connection } from "@solana/web3.js";
import { byrealAmountsForLiquidity, byrealRangeSide } from "@sofinance/engine/protocols/byreal/amounts";
import { BYREAL_ALLOWLISTED_POOLS, BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { accruedFee } from "@sofinance/engine/compound-math";
import { decodeByrealPersonalPosition, decodeByrealTickFeeGrowth, isByrealPersonalPosition, type ByrealPersonalPosition, type ByrealPoolState } from "@sofinance/engine/protocols/byreal/layout";
import { byrealPersonalPositionPda, byrealTickArrayPda, byrealTickArrayStartIndex } from "@sofinance/engine/protocols/byreal/pda";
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

/**
 * The fees a position would pay out today: its settled `tokenFeesOwed` plus what its range earned since (fee growth inside
 * the range minus the checkpoint it was last settled at, times its liquidity), the same math Raydium's reader uses. An empty
 * position has settled everything it will ever owe. A boundary tick array or tick that cannot be read for a position with
 * liquidity throws: a wrong figure here would drive a claim or compound, so it is never guessed.
 */
export async function readByrealUncollectedFees(
  connection: Pick<Connection, "getMultipleAccountsInfo">, pool: { poolId: string; state: ByrealPoolState }, position: ByrealPersonalPosition,
): Promise<{ a: bigint; b: bigint }> {
  if (position.liquidity === 0n) return { a: position.tokenFeesOwed0, b: position.tokenFeesOwed1 };
  const { tickSpacing } = pool.state;
  const poolKey = new PublicKey(pool.poolId);
  const ticks = [position.tickLower, position.tickUpper];
  const starts = ticks.map((tick) => byrealTickArrayStartIndex(tick, tickSpacing));
  const infos = await connection.getMultipleAccountsInfo(starts.map((start) => byrealTickArrayPda(poolKey, start)), "confirmed");
  const [lower, upper] = infos.map((info, index) => {
    if (!info || info.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID) throw new Error("Byreal boundary tick array missing for fee accrual");
    const growth = decodeByrealTickFeeGrowth(info.data, ticks[index]!);
    if (!growth) throw new Error("Byreal boundary tick not initialized");
    return growth;
  });
  const fee = (side: 0 | 1) => accruedFee({
    tickCurrent: pool.state.tickCurrent, tickLower: position.tickLower, tickUpper: position.tickUpper,
    global: side === 0 ? pool.state.feeGrowthGlobal0X64 : pool.state.feeGrowthGlobal1X64,
    lowerOutside: side === 0 ? lower!.feeGrowthOutside0X64 : lower!.feeGrowthOutside1X64,
    upperOutside: side === 0 ? upper!.feeGrowthOutside0X64 : upper!.feeGrowthOutside1X64,
    lastInside: side === 0 ? position.feeGrowthInside0LastX64 : position.feeGrowthInside1LastX64,
    liquidity: position.liquidity, owed: side === 0 ? position.tokenFeesOwed0 : position.tokenFeesOwed1,
  });
  return { a: fee(0), b: fee(1) };
}

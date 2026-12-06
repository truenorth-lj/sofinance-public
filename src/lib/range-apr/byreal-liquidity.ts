import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import { BYREAL_CLMM_PROGRAM_ID, byrealAllowlistedPool } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPool, decodeByrealTickArrayLiquidity, isByrealPoolAccount } from "@sofinance/engine/protocols/byreal/layout";
import { byrealTickArrayPda } from "@sofinance/engine/protocols/byreal/pda";
import { buildLiquidityBins, tickArrayStartsForWindow, windowBounds } from "./liquidity-bins";
import { halfWindowBinsFor, type OnchainPoolLiquidity } from "./onchain-liquidity";

/**
 * Byreal CLMM liquidity around the current price, in the shared range-APR shape: one pool account read, then one
 * batched read of the tick arrays covering the analysed window (dynamic or fixed layout). Allowlisted pools only;
 * any owner, pool or start-index mismatch throws. A tick array that does not exist has no initialised ticks.
 */
export async function readByrealPoolLiquidity(poolId: string, connection: Connection = rpcConnection()): Promise<OnchainPoolLiquidity> {
  if (!byrealAllowlistedPool(poolId)) throw new Error("Byreal pool is not allowlisted");
  const spec = byrealAllowlistedPool(poolId)!;
  const pool = new PublicKey(poolId);
  const info = await connection.getAccountInfo(pool, "confirmed");
  if (!info || info.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID || !isByrealPoolAccount(info.data)) throw new Error("Byreal pool account does not exist");
  const state = decodeByrealPool(info.data);
  if (state.mint0 !== spec.mintA || state.mint1 !== spec.mintB) throw new Error("Byreal pool mint mismatch");
  const { tickSpacing, tickCurrent } = state;
  const half = halfWindowBinsFor(tickSpacing);
  const { firstTick, endTick } = windowBounds(tickCurrent, tickSpacing, half);
  const starts = tickArrayStartsForWindow(firstTick, endTick, tickSpacing);
  const infos = await connection.getMultipleAccountsInfo(starts.map((start) => byrealTickArrayPda(pool, start)), "confirmed");
  const liquidityNet = new Map<number, bigint>();
  infos.forEach((account, index) => {
    if (!account) return;
    if (account.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID) throw new Error("Byreal tick array owner mismatch");
    const array = decodeByrealTickArrayLiquidity(account.data);
    if (array.poolId !== poolId || array.startTickIndex !== starts[index]) throw new Error("Byreal tick array pool or start index mismatch");
    for (const tick of array.ticks) liquidityNet.set(tick.tick, tick.liquidityNet);
  });
  return {
    poolId, mintA: state.mint0, mintB: state.mint1, decimalsA: state.decimals0, decimalsB: state.decimals1,
    tickSpacing, tickCurrent, sqrtPriceX64: state.sqrtPriceX64.toString(),
    bins: buildLiquidityBins({ tickCurrent, tickSpacing, poolLiquidity: state.liquidity, liquidityNet, halfWindowBins: half }),
  };
}

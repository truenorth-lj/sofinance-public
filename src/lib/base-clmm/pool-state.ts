import "server-only";

import { createPublicClient, http, parseAbi } from "viem";
import { base } from "viem/chains";
import {
  BASE_PUBLIC_RPC_URL, isV4Pool, UNISWAP_V4_STATE_VIEW, type BasePool,
} from "@sofinance/engine/protocols/base-cl";
import { STATE_VIEW_POSITION_ABI } from "@sofinance/engine/protocols/uniswap-v4/position-value";

export type BasePoolState = { tick: number; sqrtPriceX96: bigint };

const SLOT0 = parseAbi(["function slot0() view returns (uint160 sqrtPriceX96, int24 tick)"]);

type Reader = (pool: BasePool) => Promise<BasePoolState>;
let override: Reader | null = null;

/** Tests pin the offline catalog observation. Production reads the chain. */
export function setBasePoolStateReader(reader: Reader | null): void {
  override = reader;
}

function openBaseClient() {
  return createPublicClient({ chain: base, transport: http(BASE_PUBLIC_RPC_URL) });
}

let client: ReturnType<typeof openBaseClient> | null = null;

export function basePublicClient(): ReturnType<typeof openBaseClient> {
  client ??= openBaseClient();
  return client;
}

/** Live tick and sqrt price. Throws when the chain read fails. Does not substitute the catalog observation. */
export async function readBasePoolState(pool: BasePool): Promise<BasePoolState> {
  if (override) return override(pool);
  const rpc = basePublicClient();
  if (isV4Pool(pool)) {
    const slot = await rpc.readContract({
      address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_POSITION_ABI, functionName: "getSlot0",
      args: [pool.poolId as `0x${string}`],
    });
    return { sqrtPriceX96: slot[0], tick: slot[1] };
  }
  const slot = await rpc.readContract({ address: pool.poolId as `0x${string}`, abi: SLOT0, functionName: "slot0" });
  return { sqrtPriceX96: slot[0], tick: slot[1] };
}

/**
 * Archive reads for the one-off Base TVL backfill. Nothing here runs in the app or in a scheduled cycle.
 *
 * Free public RPCs only (no API key). Each read names a block, so the node must serve historical state: a node
 * that cannot answers with an error, never with today's value, and the fallback transport moves to the next URL.
 */
import { createPublicClient, fallback, http, parseAbi, type PublicClient } from "viem";
import { base } from "viem/chains";
import { isV4Pool, UNISWAP_V4_STATE_VIEW, type BasePool } from "@sofinance/engine/protocols/base-cl";
import { bitmapWordRange, ticksInWord, type InitializedTick } from "./reserves";

/** Free, key-less Base RPCs that answered historical `eth_call`s when this was written. Order is the retry order. */
export const FREE_ARCHIVE_RPC_URLS: readonly string[] = [
  "https://base.drpc.org",
  "https://base-rpc.publicnode.com",
  "https://base.gateway.tenderly.co",
  "https://mainnet.base.org",
];

export function createArchiveClient(urls: readonly string[] = FREE_ARCHIVE_RPC_URLS): PublicClient {
  return createPublicClient({
    chain: base,
    transport: fallback(urls.map((url) => http(url, { retryCount: 2, retryDelay: 400, timeout: 30_000 })), { rank: false }),
  }) as PublicClient;
}

/** Chainlink USD feeds on Base (8 decimals). The USD price of a token is the feed's answer at the day-end block. */
export const CHAINLINK_FEEDS = Object.freeze({
  ETH: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70",
  BTC: "0x64c911996D3c6aC71f9b455B1E8E7266BcbD848F",
  USD: "0x7e860098F58bBFC8648a4311b374B1D669a2bc6B",
} as const);
export type PriceAnchor = keyof typeof CHAINLINK_FEEDS;

const FEED_ABI = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)"]);
const POOL_ABI = parseAbi([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick)",
  "function tickBitmap(int16 wordPosition) view returns (uint256)",
  "function ticks(int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet)",
]);
const STATE_VIEW_ABI = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getTickBitmap(bytes32 poolId, int16 tick) view returns (uint256 tickBitmap)",
  "function getTickLiquidity(bytes32 poolId, int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet)",
]);

export type TickSet = { sqrtPriceX96: bigint; tick: number; ticks: InitializedTick[]; blockNumber: bigint };

/** Every initialized tick and the pool price at `blockNumber`. Throws on any failed call: a partial set is never returned. */
export async function readTickSet(client: PublicClient, pool: BasePool, blockNumber: bigint): Promise<TickSet> {
  const v4 = isV4Pool(pool);
  const poolId = pool.poolId as `0x${string}`;
  const slot = v4
    ? await client.readContract({ address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_ABI, functionName: "getSlot0", args: [poolId], blockNumber })
    : await client.readContract({ address: poolId, abi: POOL_ABI, functionName: "slot0", blockNumber });
  const { first, last } = bitmapWordRange(pool.tickSpacing);
  const words = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  const bitmaps = await client.multicall({
    allowFailure: false, blockNumber, batchSize: 16_384,
    contracts: words.map((word) => v4
      ? { address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_ABI, functionName: "getTickBitmap", args: [poolId, word] } as const
      : { address: poolId, abi: POOL_ABI, functionName: "tickBitmap", args: [word] } as const),
  }) as bigint[];
  const tickNumbers = words.flatMap((word, index) => ticksInWord(word, bitmaps[index]!, pool.tickSpacing));
  const nets = await client.multicall({
    allowFailure: false, blockNumber, batchSize: 16_384,
    contracts: tickNumbers.map((tick) => v4
      ? { address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_ABI, functionName: "getTickLiquidity", args: [poolId, tick] } as const
      : { address: poolId, abi: POOL_ABI, functionName: "ticks", args: [tick] } as const),
  }) as readonly (readonly [bigint, bigint])[];
  return {
    sqrtPriceX96: slot[0], tick: slot[1], blockNumber,
    ticks: tickNumbers.map((tick, index) => ({ tick, liquidityNet: nets[index]![1] })),
  };
}

/** The Chainlink USD answer at `blockNumber`. Throws on a non-positive answer. */
export async function readFeedUsd(client: PublicClient, anchor: PriceAnchor, blockNumber: bigint): Promise<number> {
  const round = await client.readContract({ address: CHAINLINK_FEEDS[anchor], abi: FEED_ABI, functionName: "latestRoundData", blockNumber });
  if (round[1] <= 0n) throw new Error(`Chainlink ${anchor}/USD answered ${round[1]} at block ${blockNumber}`);
  return Number(round[1]) / 1e8;
}

/** The last block whose timestamp is at or before `unixSeconds`: the block rate is measured, then a binary search runs inside a window around the estimate. */
export async function blockAtOrBefore(client: PublicClient, unixSeconds: number): Promise<bigint> {
  const head = await client.getBlock();
  if (Number(head.timestamp) <= unixSeconds) return head.number;
  const stamp = async (n: bigint) => Number((await client.getBlock({ blockNumber: n })).timestamp);
  const span = 100_000n;
  const secondsPerBlock = (Number(head.timestamp) - (await stamp(head.number - span))) / Number(span);
  const estimate = head.number - BigInt(Math.ceil((Number(head.timestamp) - unixSeconds) / secondsPerBlock));
  const margin = BigInt(Math.ceil(20_000 + Math.abs(Number(head.number - estimate)) * 0.02));
  let low = estimate - margin < 0n ? 0n : estimate - margin;
  let high = estimate + margin > head.number ? head.number : estimate + margin;
  if ((await stamp(low)) > unixSeconds) throw new Error(`Block window for ${unixSeconds} starts too late`);
  if (high !== head.number && (await stamp(high)) <= unixSeconds) throw new Error(`Block window for ${unixSeconds} ends too early`);
  while (low < high) {
    const middle = (low + high + 1n) / 2n;
    if ((await stamp(middle)) <= unixSeconds) low = middle;
    else high = middle - 1n;
  }
  return low;
}

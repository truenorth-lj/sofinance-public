import {
  createPublicClient, decodeFunctionResult, encodeFunctionData, getAddress, http, parseAbi, type Address, type Hex, type PublicClient,
} from "viem";
import { baseChain } from "../../chains/base";
import { decodePositionInfo } from "../uniswap-v4/exit-flow";
import { POSITION_MANAGER_READ_ABI } from "../uniswap-v4/open-abi";
import { positionSalt, STATE_VIEW_POSITION_ABI, unclaimedFee } from "../uniswap-v4/position-value";
import { AERODROME_POSITION_MANAGER, UNISWAP_V3_POSITION_MANAGER, UNISWAP_V4_POSITION_MANAGER, UNISWAP_V4_STATE_VIEW } from "./addresses";
import { basePoolsFor, type BasePool, type BaseVenueId } from "./catalog";

type Reader = Pick<PublicClient, "readContract" | "call">;

export type ScannedPosition = {
  tokenId: string;
  owner: Address;
  poolId: string;
  tickLower: number;
  tickUpper: number;
  liquidity: string;
  owed0: string;
  owed1: string;
};

const ENUMERABLE = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "function ownerOf(uint256 tokenId) view returns (address)",
]);
const V3_POSITIONS = parseAbi([
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);
const AERO_POSITIONS = parseAbi([
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, int24 tickSpacing, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
]);

const MANAGER: Record<BaseVenueId, Address> = {
  "aerodrome-slipstream": AERODROME_POSITION_MANAGER,
  "uniswap-v3-base": UNISWAP_V3_POSITION_MANAGER,
  "uniswap-v4-base": UNISWAP_V4_POSITION_MANAGER,
};

/** One position by token id, or null when it is not one of this venue's verified pools. */
export async function readVenuePosition(venue: BaseVenueId, tokenId: bigint, client: Reader = defaultClient()): Promise<ScannedPosition | null> {
  const manager = MANAGER[venue];
  const owner = await client.readContract({ address: manager, abi: ENUMERABLE, functionName: "ownerOf", args: [tokenId] });
  if (venue === "uniswap-v4-base") {
    const rows = await scanV4(owner, client);
    return rows.find((row) => row.tokenId === tokenId.toString()) ?? null;
  }
  const position = venue === "aerodrome-slipstream"
    ? await client.readContract({ address: manager, abi: AERO_POSITIONS, functionName: "positions", args: [tokenId] })
    : await client.readContract({ address: manager, abi: V3_POSITIONS, functionName: "positions", args: [tokenId] });
  const pool = basePoolsFor(venue).find((item) => item.token0.address === getAddress(position[2]) && item.token1.address === getAddress(position[3]));
  if (!pool) return null;
  const owed = await uncollectedFees(client, manager, tokenId, owner);
  return row(pool, owner, tokenId, position[5], position[6], position[7], owed.amount0, owed.amount1);
}

/** Wallet positions in the verified pools of one venue. An RPC failure returns an empty list. */
export async function scanVenuePositions(venue: BaseVenueId, owner: Address, client: Reader = defaultClient()): Promise<ScannedPosition[]> {
  if (venue === "uniswap-v4-base") return scanV4(owner, client);
  const manager = MANAGER[venue];
  const balance = await client.readContract({ address: manager, abi: ENUMERABLE, functionName: "balanceOf", args: [owner] });
  const count = balance > 50n ? 50n : balance;
  const pools = basePoolsFor(venue);
  const found: ScannedPosition[] = [];
  for (let index = 0n; index < count; index += 1n) {
    const tokenId = await client.readContract({ address: manager, abi: ENUMERABLE, functionName: "tokenOfOwnerByIndex", args: [owner, index] });
    const position = venue === "aerodrome-slipstream"
      ? await client.readContract({ address: manager, abi: AERO_POSITIONS, functionName: "positions", args: [tokenId] })
      : await client.readContract({ address: manager, abi: V3_POSITIONS, functionName: "positions", args: [tokenId] });
    const token0 = getAddress(position[2]);
    const token1 = getAddress(position[3]);
    const pool = pools.find((item) => item.token0.address === token0 && item.token1.address === token1);
    if (!pool || position[7] === 0n) continue;
    const owed = await uncollectedFees(client, manager, tokenId, owner);
    found.push(row(pool, owner, tokenId, position[5], position[6], position[7], owed.amount0, owed.amount1));
  }
  return found;
}

async function scanV4(owner: Address, client: Reader): Promise<ScannedPosition[]> {
  const manager = UNISWAP_V4_POSITION_MANAGER;
  const balance = await client.readContract({ address: manager, abi: ENUMERABLE, functionName: "balanceOf", args: [owner] });
  const count = balance > 50n ? 50n : balance;
  const pools = basePoolsFor("uniswap-v4-base");
  const found: ScannedPosition[] = [];
  for (let index = 0n; index < count; index += 1n) {
    const tokenId = await client.readContract({ address: manager, abi: ENUMERABLE, functionName: "tokenOfOwnerByIndex", args: [owner, index] });
    const [key, info] = await client.readContract({ address: manager, abi: POSITION_MANAGER_READ_ABI, functionName: "getPoolAndPositionInfo", args: [tokenId] });
    const pool = pools.find((item) => item.token0.address === getAddress(key.currency0) && item.token1.address === getAddress(key.currency1) && item.feePips === key.fee && item.tickSpacing === key.tickSpacing);
    if (!pool) continue;
    const { tickLower, tickUpper } = decodePositionInfo(info);
    const position = await client.readContract({
      address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_POSITION_ABI, functionName: "getPositionInfo",
      args: [pool.poolId as `0x${string}`, manager, tickLower, tickUpper, positionSalt(tokenId)],
    });
    const growth = await client.readContract({
      address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_POSITION_ABI, functionName: "getFeeGrowthInside",
      args: [pool.poolId as `0x${string}`, tickLower, tickUpper],
    });
    const liquidity = position[0];
    if (liquidity === 0n) continue;
    const owed0 = unclaimedFee(liquidity, growth[0], position[1]);
    const owed1 = unclaimedFee(liquidity, growth[1], position[2]);
    found.push(row(pool, owner, tokenId, tickLower, tickUpper, liquidity, owed0, owed1));
  }
  return found;
}

const COLLECT = parseAbi([
  "function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) returns (uint256 amount0, uint256 amount1)",
]);
const UINT128_MAX = (1n << 128n) - 1n;

/**
 * `positions().tokensOwed` stays 0 until the position is poked. A `collect` eth_call from the owner
 * pokes and returns the fees that collect would pay. Nothing is sent.
 */
async function uncollectedFees(client: Reader, manager: Address, tokenId: bigint, owner: Address): Promise<{ amount0: bigint; amount1: bigint }> {
  const data = encodeFunctionData({
    abi: COLLECT, functionName: "collect",
    args: [{ tokenId, recipient: owner, amount0Max: UINT128_MAX, amount1Max: UINT128_MAX }],
  });
  const result = await client.call({ to: manager, data, account: owner });
  const decoded = decodeFunctionResult({ abi: COLLECT, functionName: "collect", data: (result.data ?? "0x") as Hex });
  return { amount0: decoded[0], amount1: decoded[1] };
}

function defaultClient(): Reader {
  return createPublicClient({ chain: baseChain, transport: http(baseChain.rpcUrls.default.http[0]) });
}

function row(pool: BasePool, owner: Address, tokenId: bigint, tickLower: number, tickUpper: number, liquidity: bigint, owed0: bigint, owed1: bigint): ScannedPosition {
  return {
    tokenId: tokenId.toString(), owner, poolId: pool.poolId, tickLower, tickUpper,
    liquidity: liquidity.toString(), owed0: owed0.toString(), owed1: owed1.toString(),
  };
}

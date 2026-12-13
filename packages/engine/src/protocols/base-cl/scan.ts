import { createPublicClient, getAddress, http, parseAbi, type Address } from "viem";
import { baseChain } from "../../chains/base";
import { AERODROME_POSITION_MANAGER, UNISWAP_V3_POSITION_MANAGER, UNISWAP_V4_POSITION_MANAGER } from "./addresses";
import { basePoolsFor, type BasePool, type BaseVenueId } from "./catalog";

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
export async function readVenuePosition(venue: BaseVenueId, tokenId: bigint): Promise<ScannedPosition | null> {
  const client = createPublicClient({ chain: baseChain, transport: http(baseChain.rpcUrls.default.http[0]) });
  const manager = MANAGER[venue];
  const owner = await client.readContract({ address: manager, abi: ENUMERABLE, functionName: "ownerOf", args: [tokenId] });
  if (venue === "uniswap-v4-base") {
    const rows = await scanV4(owner);
    return rows.find((row) => row.tokenId === tokenId.toString()) ?? null;
  }
  const position = venue === "aerodrome-slipstream"
    ? await client.readContract({ address: manager, abi: AERO_POSITIONS, functionName: "positions", args: [tokenId] })
    : await client.readContract({ address: manager, abi: V3_POSITIONS, functionName: "positions", args: [tokenId] });
  const pool = basePoolsFor(venue).find((item) => item.token0.address === getAddress(position[2]) && item.token1.address === getAddress(position[3]));
  if (!pool) return null;
  return row(pool, owner, tokenId, position[5], position[6], position[7], position[10], position[11]);
}

/** Wallet positions in the verified pools of one venue. An RPC failure returns an empty list. */
export async function scanVenuePositions(venue: BaseVenueId, owner: Address): Promise<ScannedPosition[]> {
  if (venue === "uniswap-v4-base") return scanV4(owner);
  const client = createPublicClient({ chain: baseChain, transport: http(baseChain.rpcUrls.default.http[0]) });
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
    found.push(row(pool, owner, tokenId, position[5], position[6], position[7], position[10], position[11]));
  }
  return found;
}

async function scanV4(owner: Address): Promise<ScannedPosition[]> {
  const client = createPublicClient({ chain: baseChain, transport: http(baseChain.rpcUrls.default.http[0]) });
  const manager = UNISWAP_V4_POSITION_MANAGER;
  const balance = await client.readContract({ address: manager, abi: ENUMERABLE, functionName: "balanceOf", args: [owner] });
  const count = balance > 50n ? 50n : balance;
  const pools = basePoolsFor("uniswap-v4-base");
  const abi = parseAbi([
    "function getPoolAndPositionInfo(uint256 tokenId) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, uint256 info)",
    "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
  ]);
  const found: ScannedPosition[] = [];
  for (let index = 0n; index < count; index += 1n) {
    const tokenId = await client.readContract({ address: manager, abi: ENUMERABLE, functionName: "tokenOfOwnerByIndex", args: [owner, index] });
    const [key] = await client.readContract({ address: manager, abi, functionName: "getPoolAndPositionInfo", args: [tokenId] });
    const liquidity = await client.readContract({ address: manager, abi, functionName: "getPositionLiquidity", args: [tokenId] });
    const pool = pools.find((item) => item.token0.address === getAddress(key.currency0) && item.token1.address === getAddress(key.currency1) && item.feePips === key.fee);
    if (!pool || liquidity === 0n) continue;
    found.push({
      tokenId: tokenId.toString(), owner, poolId: pool.poolId,
      tickLower: pool.tickCurrent - pool.tickSpacing, tickUpper: pool.tickCurrent + pool.tickSpacing,
      liquidity: liquidity.toString(), owed0: "0", owed1: "0",
    });
  }
  return found;
}

function row(pool: BasePool, owner: Address, tokenId: bigint, tickLower: number, tickUpper: number, liquidity: bigint, owed0: bigint, owed1: bigint): ScannedPosition {
  return {
    tokenId: tokenId.toString(), owner, poolId: pool.poolId, tickLower, tickUpper,
    liquidity: liquidity.toString(), owed0: owed0.toString(), owed1: owed1.toString(),
  };
}

import { decodeFunctionResult, encodeFunctionData, type Address, type Hex } from "viem";
import { BASE_RPC_URLS } from "./erc20-symbol";
import { formatFeeTier } from "./parse";
import type { ListedPool } from "./types";

/** Uniswap v4 StateView on Base mainnet. `getSlot0` returns the current LP fee. */
const BASE_STATE_VIEW = "0xa3c0c9b65bad0b08107aa264b0f3db444b867a71";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const PIPS_PER_PERCENT = 10_000;

export const poolFeeAbi = [
  { type: "function", name: "fee", stateMutability: "view", inputs: [], outputs: [{ type: "uint24" }] },
  { type: "function", name: "tickSpacing", stateMutability: "view", inputs: [], outputs: [{ type: "int24" }] },
  { type: "function", name: "factory", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "tickSpacingToFee", stateMutability: "view", inputs: [{ name: "tickSpacing", type: "int24" }], outputs: [{ type: "uint24" }] },
] as const;

export const stateViewAbi = [
  {
    type: "function",
    name: "getSlot0",
    stateMutability: "view",
    inputs: [{ name: "poolId", type: "bytes32" }],
    outputs: [
      { name: "sqrtPriceX96", type: "uint160" },
      { name: "tick", type: "int24" },
      { name: "protocolFee", type: "uint24" },
      { name: "lpFee", type: "uint24" },
    ],
  },
] as const;

const multicallAbi = [
  {
    type: "function",
    name: "aggregate3",
    stateMutability: "payable",
    inputs: [{
      name: "calls",
      type: "tuple[]",
      components: [
        { name: "target", type: "address" },
        { name: "allowFailure", type: "bool" },
        { name: "callData", type: "bytes" },
      ],
    }],
    outputs: [{
      name: "returnData",
      type: "tuple[]",
      components: [
        { name: "success", type: "bool" },
        { name: "returnData", type: "bytes" },
      ],
    }],
  },
] as const;

type FeeLabel = { feeTier: string; feeTierPct: number };

/** Aerodrome `fee()` is the live swap fee. It is dynamic when it differs from the factory's base fee. */
export function labelAerodromeFee(currentPips: number, basePips: number | null): FeeLabel | null {
  const pct = pipsToPercent(currentPips);
  if (pct === null) return null;
  const dynamic = basePips === null || basePips !== currentPips;
  return { feeTier: dynamic ? `${formatFeeTier(pct)} current fee` : formatFeeTier(pct), feeTierPct: pct };
}

/** Uniswap v4 `lpFee` is the current LP fee, including dynamic-fee pools. */
export function labelV4Fee(lpFeePips: number): FeeLabel | null {
  const pct = pipsToPercent(lpFeePips);
  if (pct === null) return null;
  return { feeTier: `${formatFeeTier(pct)} current`, feeTierPct: pct };
}

function pipsToPercent(pips: number): number | null {
  if (!Number.isInteger(pips) || pips <= 0 || pips > 100_000) return null;
  return pips / PIPS_PER_PERCENT;
}

type Call = { target: Hex; callData: Hex };
type CallResult = { success: boolean; returnData: Hex };

function isAddress(value: string): value is Hex {
  return /^0x[0-9a-f]{40}$/.test(value);
}

function isV4Id(value: string): value is Hex {
  return /^0x[0-9a-f]{64}$/.test(value);
}

async function aggregateChunked(calls: readonly Call[], fetcher: typeof fetch, rpcUrls: readonly string[]): Promise<CallResult[] | null> {
  if (!calls.length) return [];
  const out: CallResult[] = [];
  for (let start = 0; start < calls.length; start += 24) {
    const slice = calls.slice(start, start + 24);
    const part = await aggregate(slice, fetcher, rpcUrls);
    if (!part) return null;
    out.push(...part);
  }
  return out;
}

async function aggregate(calls: readonly Call[], fetcher: typeof fetch, rpcUrls: readonly string[]): Promise<CallResult[] | null> {
  if (!calls.length) return [];
  const data = encodeFunctionData({
    abi: multicallAbi,
    functionName: "aggregate3",
    args: [calls.map((call) => ({ target: call.target, allowFailure: true, callData: call.callData }))],
  });
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: MULTICALL3, data }, "latest"] });
  for (const url of rpcUrls) {
    try {
      const response = await fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body,
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) continue;
      const payload = await response.json() as { result?: unknown } | { result?: unknown }[];
      const row = Array.isArray(payload) ? payload[0] : payload;
      if (typeof row?.result !== "string" || !row.result.startsWith("0x")) continue;
      const decoded = decodeFunctionResult({ abi: multicallAbi, functionName: "aggregate3", data: row.result as Hex });
      if (decoded.length !== calls.length) continue;
      return decoded.map((item) => ({ success: item.success, returnData: item.returnData }));
    } catch {
      // The next public endpoint may still answer this batch.
    }
  }
  return null;
}

function word(result: CallResult | undefined, name: "fee" | "tickSpacing" | "factory" | "tickSpacingToFee"): bigint | null {
  if (!result?.success || result.returnData === "0x") return null;
  try {
    const decoded = decodeFunctionResult({ abi: poolFeeAbi, functionName: name, data: result.returnData });
    return typeof decoded === "bigint" ? decoded : BigInt(decoded);
  } catch {
    return null;
  }
}

function pips(value: bigint | null): number | null {
  if (value === null || value <= 0n || value > 100_000n) return null;
  return Number(value);
}

/**
 * Read Aerodrome `fee()` (and the factory base fee) plus Uniswap v4 `getSlot0` lpFee.
 * The GeckoTerminal pool-name percent is not a swap fee and is not read here.
 * One Multicall3 batch per round. A failed read leaves that pool's fee unset.
 */
export async function readSwapFees(
  pools: readonly ListedPool[],
  fetcher: typeof fetch = fetch,
  rpcUrls?: readonly string[],
): Promise<Map<string, FeeLabel>> {
  const urls = rpcUrls?.length ? rpcUrls : BASE_RPC_URLS;
  const labels = new Map<string, FeeLabel>();
  const aero = pools.filter((pool) => isAddress(pool.poolId));
  const v4 = pools.filter((pool) => isV4Id(pool.poolId));
  const calls: Call[] = [];
  for (const pool of aero) {
    const target = pool.poolId as Hex;
    calls.push(
      { target, callData: encodeFunctionData({ abi: poolFeeAbi, functionName: "fee" }) },
      { target, callData: encodeFunctionData({ abi: poolFeeAbi, functionName: "tickSpacing" }) },
      { target, callData: encodeFunctionData({ abi: poolFeeAbi, functionName: "factory" }) },
    );
  }
  for (const pool of v4) {
    calls.push({
      target: BASE_STATE_VIEW,
      callData: encodeFunctionData({ abi: stateViewAbi, functionName: "getSlot0", args: [pool.poolId as Hex] }),
    });
  }
  const first = await aggregateChunked(calls, fetcher, urls);
  if (!first) return labels;

  const baseCalls: { poolId: string; factory: Hex; spacing: number; current: number }[] = [];
  aero.forEach((pool, index) => {
    const fee = pips(word(first[index * 3], "fee"));
    const spacingWord = word(first[index * 3 + 1], "tickSpacing");
    const factoryWord = word(first[index * 3 + 2], "factory");
    const spacing = spacingWord === null ? null : Number(spacingWord);
    const factory = factoryWord === null ? null : `0x${factoryWord.toString(16).padStart(40, "0")}`.toLowerCase();
    if (fee === null) return;
    if (spacing === null || !Number.isInteger(spacing) || spacing <= 0 || !factory || !isAddress(factory)) {
      const label = labelAerodromeFee(fee, null);
      if (label) labels.set(pool.poolId, label);
      return;
    }
    baseCalls.push({ poolId: pool.poolId, factory, spacing, current: fee });
  });

  v4.forEach((pool, index) => {
    const result = first[aero.length * 3 + index];
    if (!result?.success) return;
    try {
      const decoded = decodeFunctionResult({ abi: stateViewAbi, functionName: "getSlot0", data: result.returnData });
      const label = labelV4Fee(Number(decoded[3]));
      if (label) labels.set(pool.poolId, label);
    } catch {
      // This pool stays unlabeled.
    }
  });

  const second = await aggregateChunked(baseCalls.map((call) => ({
    target: call.factory,
    callData: encodeFunctionData({ abi: poolFeeAbi, functionName: "tickSpacingToFee", args: [call.spacing] }),
  })), fetcher, urls);
  baseCalls.forEach((call, index) => {
    const base = second ? pips(word(second[index], "tickSpacingToFee")) : null;
    const label = labelAerodromeFee(call.current, base);
    if (label) labels.set(call.poolId, label);
  });
  return labels;
}

/** Current Uniswap v4 slot0. `stateView` is the chain's StateView contract. */
export async function readSlot0(
  poolId: Hex,
  stateView: Address,
  fetcher: typeof fetch = fetch,
  rpcUrls: readonly string[] = ["https://sepolia.base.org", "https://base-sepolia.publicnode.com"],
): Promise<{ sqrtPriceX96: bigint; tick: number; lpFee: number } | null> {
  const data = encodeFunctionData({ abi: stateViewAbi, functionName: "getSlot0", args: [poolId] });
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: stateView, data }, "latest"] });
  for (const url of rpcUrls) {
    try {
      const response = await fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body,
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) continue;
      const payload = await response.json() as { result?: unknown };
      if (typeof payload.result !== "string" || !payload.result.startsWith("0x")) continue;
      const decoded = decodeFunctionResult({ abi: stateViewAbi, functionName: "getSlot0", data: payload.result as Hex });
      if (decoded[0] <= 0n) continue;
      return { sqrtPriceX96: decoded[0], tick: Number(decoded[1]), lpFee: Number(decoded[3]) };
    } catch {
      // Try the next public endpoint.
    }
  }
  return null;
}

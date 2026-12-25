import { uiFor } from "@/lib/dex/ui";
import { CURATED_TOKEN_NAMES } from "@/lib/curated-token-names";
import type { RhcPoolSummary, RhcPoolView } from "@/lib/evm-client-types";
export type { RhcPoolSummary } from "@/lib/evm-client-types";
import type { UnifiedPool, UnifiedProtocol } from "./model";

/** The fields `/api/rwa-pairs` and `/api/protocol-pools` (Orca / Meteora) rows share. */
export type SolanaPoolRow = {
  poolAddress: string;
  protocol?: string;
  mintA: string;
  mintB: string;
  symbolA: string;
  symbolB: string;
  nameA: string;
  nameB: string;
  wrappedSymbol: string;
  plainSymbol: string;
  feeTierBps: number | null;
  /** The fee tier is a base fee the DEX adjusts (`/api/rwa-pairs` rows). */
  adaptiveFee?: boolean;
  tvlUsd: number | null;
  volume24hUsd: number | null;
  estimatedFeeAprPct: number | null;
  priceBPerA?: number | null;
  multiplierA?: number;
  multiplierB?: number;
  /** Official fair price as token B per token A when it is not the ScaledUi ratio (SOL/hSOL). */
  fairPriceBPerA?: number;
  /** USD per real share (server `withUsdPerShare`); absent when unknown. */
  usdPerShare?: number;
  token2022A: boolean;
  token2022B: boolean;
  freezeRisk: boolean;
  /** Token settings opening does not handle yet (`/api/rwa-pairs` rows: `unsupported`). */
  unsupported?: { issues: string[]; mints?: string[] };
};

const SOLANA_PROTOCOLS = new Set<UnifiedProtocol>(["raydium-clmm", "orca-whirlpool", "meteora-dlmm", "byreal-clmm"]);
const BASE_PROTOCOLS = new Set<UnifiedProtocol>(["aerodrome-slipstream", "uniswap-v3-base", "uniswap-v4-base"]);

/** A Base protocol-pools row. Kept here so the list mapper does not import a venue module. */
export type BasePoolRow = {
  poolAddress: string;
  protocol?: string;
  mintA: string;
  mintB: string;
  symbolA: string;
  symbolB: string;
  nameA: string;
  nameB: string;
  feeTierBps: number | null;
  adaptiveFee?: boolean;
  liveFee?: boolean;
  feeDelayed?: boolean;
  tvlUsd: number | null;
  volume24hUsd: number | null;
  estimatedFeeAprPct: number | null;
};

export function basePool(row: BasePoolRow): UnifiedPool | null {
  if (!row.protocol || !BASE_PROTOCOLS.has(row.protocol as UnifiedProtocol)) return null;
  return {
    key: `base:${row.poolAddress.toLowerCase()}`,
    chain: "base",
    protocol: row.protocol as UnifiedProtocol,
    poolAddress: row.poolAddress,
    pairLabel: `${row.symbolA}/${row.symbolB}`,
    symbolA: row.symbolA,
    symbolB: row.symbolB,
    nameA: row.nameA,
    nameB: row.nameB,
    mintA: row.mintA,
    mintB: row.mintB,
    feeTierBps: row.feeTierBps,
    ...(row.adaptiveFee === true ? { adaptiveFee: true as const } : {}),
    ...(row.liveFee === true ? { liveFee: true as const } : {}),
    ...(row.feeDelayed === true ? { feeDelayed: true as const } : {}),
    tvlUsd: row.tvlUsd,
    volume24hUsd: row.volume24hUsd,
    poolFeeApr24hPct: row.estimatedFeeAprPct,
  };
}

export function solanaPool(row: SolanaPoolRow): UnifiedPool {
  const protocol = (SOLANA_PROTOCOLS.has(row.protocol as UnifiedProtocol) ? row.protocol : "raydium-clmm") as UnifiedProtocol;
  return {
    key: `solana:${row.poolAddress}`,
    chain: "solana",
    protocol,
    poolAddress: row.poolAddress,
    pairLabel: `${row.wrappedSymbol}/${row.plainSymbol}`,
    symbolA: row.symbolA,
    symbolB: row.symbolB,
    nameA: CURATED_TOKEN_NAMES[row.mintA] ?? row.nameA,
    nameB: CURATED_TOKEN_NAMES[row.mintB] ?? row.nameB,
    mintA: row.mintA,
    mintB: row.mintB,
    feeTierBps: row.feeTierBps,
    ...(row.adaptiveFee === true ? { adaptiveFee: true as const } : {}),
    tvlUsd: row.tvlUsd,
    volume24hUsd: row.volume24hUsd,
    poolFeeApr24hPct: row.estimatedFeeAprPct,
    ...(row.priceBPerA !== undefined && row.priceBPerA !== null ? { priceBPerA: row.priceBPerA } : {}),
    ...(row.multiplierA !== undefined ? { multiplierA: row.multiplierA } : {}),
    ...(row.multiplierB !== undefined ? { multiplierB: row.multiplierB } : {}),
    ...(typeof row.fairPriceBPerA === "number" && Number.isFinite(row.fairPriceBPerA) && row.fairPriceBPerA > 0 ? { fairPriceBPerA: row.fairPriceBPerA } : {}),
    ...(typeof row.usdPerShare === "number" && Number.isFinite(row.usdPerShare) && row.usdPerShare > 0 ? { usdPerShare: row.usdPerShare } : {}),
    ...(row.unsupported?.issues.length ? { unsupportedIssues: row.unsupported.issues } : {}),
  };
}

/** Existing RHC callers resolve their pure presentation policy from the registered descriptor. */
export function rhcPairLabel(poolId: string, separator = "/"): string | null {
  return uiFor("uniswap-v4-rhc").nativePoolPresentation?.pairLabel(poolId, separator) ?? null;
}

export function rhcPool(summary: RhcPoolSummary): UnifiedPool | null {
  return uiFor("uniswap-v4-rhc").nativePoolPresentation?.pool(summary) ?? null;
}

export function rhcPoolView(summary: RhcPoolSummary): RhcPoolView | null {
  return uiFor("uniswap-v4-rhc").nativePoolPresentation?.openView(summary) ?? null;
}

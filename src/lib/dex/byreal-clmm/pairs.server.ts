import "@/lib/engine-host";
import "server-only";

import { PublicKey } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { poolFeeAprPct } from "@sofinance/engine/fee-apr";
import { BYREAL_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/byreal/constants";
import { byrealLpFeeFraction, byrealTradeFeeFraction } from "@sofinance/engine/protocols/byreal/layout";
import { FEE_APR_ESTIMATE_LABEL } from "@/lib/rwa-pairing";
import { geckoGatedJson } from "@/lib/pool-metrics/gecko-fetch";
import type { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import type { JsonResult, RetryOptions } from "@/lib/range-apr/upstream-retry";
import { logSafeError } from "@/lib/safe-error-log";
import { applyOnchainFreezeRisk, sortPairs, type RwaPairRow } from "@/lib/rwa-pairs";
import type { ByrealPairsResult } from "./pairs-types";
import { readByrealPool, type ByrealOpenDeps, type ByrealPoolSnapshot } from "./open.server";
import { NO_FEE_POLICY } from "../fees";
import { bpsFeeStrategy } from "../fees";

/**
 * Listed Byreal pool rows. Volume and the fee figure come from GeckoTerminal's 24h volume
 * times the on-chain trade fee times the share LPs keep. Byreal's own volume and fee APR
 * are not used.
 */
const GECKO = "https://api.geckoterminal.com/api/v2/networks/solana/pools";
const SOURCE = `Solana RPC: Byreal pool account; ${GECKO}/{address} (24h volume and token prices). Byreal's published fee APR is not used.`;

export type GeckoPool = {
  volume24hUsd: number | null;
  reserveUsd: number | null;
  priceByMint: Map<string, number>;
  /** Pool creation time (unix seconds) when GeckoTerminal reports it. */
  createdAtSeconds: number | null;
};

function numberOrNull(value: unknown): number | null {
  const parsed = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function parseGeckoPool(body: unknown): GeckoPool {
  const data = (body as { data?: { attributes?: Record<string, unknown>; relationships?: Record<string, { data?: { id?: string } }> } } | null)?.data;
  const attributes = data?.attributes ?? {};
  const volume = attributes.volume_usd as { h24?: unknown } | undefined;
  const baseId = data?.relationships?.base_token?.data?.id?.replace(/^solana_/, "") ?? "";
  const quoteId = data?.relationships?.quote_token?.data?.id?.replace(/^solana_/, "") ?? "";
  const priceByMint = new Map<string, number>();
  const basePrice = numberOrNull(attributes.base_token_price_usd);
  const quotePrice = numberOrNull(attributes.quote_token_price_usd);
  if (baseId && basePrice !== null) priceByMint.set(baseId, basePrice);
  if (quoteId && quotePrice !== null) priceByMint.set(quoteId, quotePrice);
  const created = typeof attributes.pool_created_at === "string" ? Date.parse(attributes.pool_created_at) : NaN;
  return {
    volume24hUsd: numberOrNull(volume?.h24), reserveUsd: numberOrNull(attributes.reserve_in_usd), priceByMint,
    createdAtSeconds: Number.isFinite(created) && created > 0 ? Math.floor(created / 1000) : null,
  };
}

export function byrealFeeAprPct(input: {
  volume24hUsd: number | null; tvlUsd: number | null; poolTradeFeeRate: number; configTradeFeeRate: number;
  protocolFeeRate: number; fundFeeRate: number;
}): number | null {
  if (input.volume24hUsd === null || input.tvlUsd === null) return null;
  const feeRate = byrealTradeFeeFraction(input.poolTradeFeeRate, input.configTradeFeeRate);
  const lpFeeFraction = byrealLpFeeFraction(input.protocolFeeRate, input.fundFeeRate);
  if (feeRate === null || lpFeeFraction === null) return null;
  return poolFeeAprPct({ feeRate, dailyVolumeUsd: input.volume24hUsd, tvlUsd: input.tvlUsd, lpFeeFraction });
}

/** The pool read's Data Cache lifetime: the shared cache serves the last good body when GeckoTerminal answers 429. */
const GECKO_POOL_REVALIDATE_S = 5 * 60;

type GeckoPoolReadOptions = { signal?: AbortSignal; gate?: ThrottleGate; retry?: RetryOptions };

/**
 * One GeckoTerminal pool (24h volume, token prices, reserve) through the shared GeckoTerminal gate, so a Byreal read
 * spaces itself with every other pool-metrics call and honours a cooldown after a 429. A failure is logged (status and
 * reason only, never headers) and read as "no data": the callers say "unavailable" rather than guess.
 */
export async function geckoPool(poolId: string, fetcher: typeof fetch, options: GeckoPoolReadOptions = {}): Promise<GeckoPool | null> {
  const result = await geckoGatedJson(fetcher, `${GECKO}/${poolId}`, {
    gate: options.gate, retry: { ...options.retry, ...(options.signal ? { signal: options.signal } : {}) },
    init: { next: { revalidate: GECKO_POOL_REVALIDATE_S } },
  }).catch((error: unknown): JsonResult => ({ ok: false, reason: error instanceof Error ? error.message : "request failed" }));
  if (!result.ok) {
    logSafeError("Byreal GeckoTerminal pool read failed", { venue: "byreal-clmm", poolId, reason: result.reason, status: result.status });
    return null;
  }
  return parseGeckoPool(result.body);
}

/** Pool vault balances in UI units, or null when either vault cannot be read. */
export async function vaultBalances(connection: ByrealOpenDeps["connection"], pool: ByrealPoolSnapshot): Promise<{ ui0: number; ui1: number } | null> {
  const accounts = await Promise.all([
    connection.getTokenAccountBalance(new PublicKey(pool.state.vault0), "confirmed").catch(() => null),
    connection.getTokenAccountBalance(new PublicKey(pool.state.vault1), "confirmed").catch(() => null),
  ]);
  const ui0 = accounts[0] ? Number(accounts[0].value.uiAmountString ?? accounts[0].value.uiAmount) : NaN;
  const ui1 = accounts[1] ? Number(accounts[1].value.uiAmountString ?? accounts[1].value.uiAmount) : NaN;
  return Number.isFinite(ui0) && Number.isFinite(ui1) ? { ui0, ui1 } : null;
}

export async function vaultUsd(connection: ByrealOpenDeps["connection"], pool: ByrealPoolSnapshot, prices: Map<string, number>): Promise<number | null> {
  const balances = await vaultBalances(connection, pool);
  const price0 = prices.get(pool.state.mint0);
  const price1 = prices.get(pool.state.mint1);
  if (!balances || price0 === undefined || price1 === undefined) return null;
  return balances.ui0 * price0 + balances.ui1 * price1;
}

/** Read-only deps for pool reads: the swap fee strategy is never used, so it is the no-fee one. */
export function byrealReadDeps(connection: ByrealOpenDeps["connection"]): ByrealOpenDeps {
  const noFee: SwapFeeConfig = { wallet: null, bps: 0 };
  return { connection, fees: bpsFeeStrategy(NO_FEE_POLICY), feeConfig: () => noFee };
}

function rowOf(pool: ByrealPoolSnapshot, gecko: GeckoPool | null, tvlUsd: number | null): RwaPairRow {
  const feeRate = byrealTradeFeeFraction(pool.state.tradeFeeRate, pool.config.tradeFeeRate);
  const lp = byrealLpFeeFraction(pool.config.protocolFeeRate, pool.config.fundFeeRate);
  const volume24hUsd = gecko?.volume24hUsd ?? null;
  const fees24hUsd = feeRate !== null && lp !== null && volume24hUsd !== null ? feeRate * volume24hUsd * lp : null;
  const spec = pool.spec;
  return {
    poolAddress: pool.poolId,
    protocol: "byreal-clmm",
    mintA: spec.mintA,
    mintB: spec.mintB,
    symbolA: spec.symbolA,
    symbolB: spec.symbolB,
    nameA: spec.nameA,
    nameB: spec.nameB,
    baseSymbol: spec.baseSymbol,
    wrappedSymbol: spec.wrappedSymbol,
    plainSymbol: spec.plainSymbol,
    wrapKind: spec.wrapKind,
    relatedness: "allowlisted",
    qualificationA: "allowlist",
    qualificationB: "allowlist",
    preferredTags: false,
    jupiterTagsA: [],
    jupiterTagsB: [],
    feeRate,
    feeTierBps: feeRate === null ? null : (feeRate * 1_000_000) / 100,
    tvlUsd,
    volume24hUsd,
    fees24hUsd,
    raydiumFeeApr24h: null,
    estimatedFeeAprPct: byrealFeeAprPct({
      volume24hUsd, tvlUsd, poolTradeFeeRate: pool.state.tradeFeeRate, configTradeFeeRate: pool.config.tradeFeeRate,
      protocolFeeRate: pool.config.protocolFeeRate, fundFeeRate: pool.config.fundFeeRate,
    }),
    estimatedFeeAprLabel: FEE_APR_ESTIMATE_LABEL,
    token2022A: pool.tokenProgram0 !== "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    token2022B: pool.tokenProgram1 !== "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    freezeRiskA: false,
    freezeRiskB: false,
    freezeRisk: false,
  };
}

export async function discoverByrealPairs(options: { fetcher?: typeof fetch; connection?: ByrealOpenDeps["connection"] | null; signal?: AbortSignal } = {}): Promise<ByrealPairsResult> {
  const connection = options.connection === null ? null : options.connection ?? rpcConnection();
  const fetcher = options.fetcher ?? fetch;
  const deps = byrealReadDeps(connection ?? rpcConnection());
  const pairs: RwaPairRow[] = [];
  for (const spec of BYREAL_ALLOWLISTED_POOLS) {
    if (!connection) break;
    const pool = await readByrealPool(deps, spec.poolAddress);
    const gecko = await geckoPool(pool.poolId, fetcher, { signal: options.signal });
    const priced = gecko ? await vaultUsd(connection, pool, gecko.priceByMint) : null;
    pairs.push(rowOf(pool, gecko, priced ?? gecko?.reserveUsd ?? null));
  }
  const freeze = connection ? await applyOnchainFreezeRisk(pairs, connection) : { pairs, source: "onchain" as const };
  return {
    protocol: "byreal-clmm",
    readOnly: true,
    pairs: sortPairs(freeze.pairs, "estimatedFeeApr"),
    fetchedAt: new Date().toISOString(),
    source: SOURCE,
    freezeRiskSource: freeze.source,
  };
}

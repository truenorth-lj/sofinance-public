import { FEE_NOTE } from "./copy";
import type { ListedPool } from "./types";
import { COINBASE_STOCK_ID, STOCK_SYMBOL, venueForDex } from "./venues";

export type GeckoToken = {
  address: string;
  symbol: string;
  name: string;
  coingeckoCoinId: string | null;
};

export type RawPool = {
  address: string;
  name: string;
  dexId: string | null;
  tvlUsd: number | null;
  volume24hUsd: number | null;
  feePct: number | null;
  baseTokenId: string | null;
  quoteTokenId: string | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function feePctFromName(name: string): number | null {
  const match = /(\d+(?:\.\d+)?)\s*%/.exec(name);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value >= 0 && value < 100 ? value : null;
}

export function formatFeeTier(pct: number): string {
  return `${(Math.round(pct * 10_000) / 10_000).toString()}%`;
}

function tokenId(value: unknown): string | null {
  const data = record(record(value)?.data);
  return typeof data?.id === "string" ? data.id : null;
}

function dexIdOf(value: unknown): string | null {
  const data = record(record(value)?.data);
  return typeof data?.id === "string" ? data.id : null;
}

export function parseGeckoPoolPage(body: unknown, fallbackDexId?: string): { pools: RawPool[]; tokens: GeckoToken[] } {
  const root = record(body);
  const tokens: GeckoToken[] = [];
  for (const item of Array.isArray(root?.included) ? root.included : []) {
    const row = record(item);
    const attributes = record(row?.attributes);
    if (!row || row.type !== "token" || !attributes) continue;
    const address = typeof attributes.address === "string" ? attributes.address : null;
    const symbol = typeof attributes.symbol === "string" ? attributes.symbol : null;
    if (!address || !symbol) continue;
    tokens.push({
      address,
      symbol,
      name: typeof attributes.name === "string" ? attributes.name : symbol,
      coingeckoCoinId: typeof attributes.coingecko_coin_id === "string" ? attributes.coingecko_coin_id : null,
    });
  }
  const pools: RawPool[] = [];
  const rows = Array.isArray(root?.data) ? root.data : root?.data ? [root.data] : [];
  for (const item of rows) {
    const row = record(item);
    const attributes = record(row?.attributes);
    const relationships = record(row?.relationships);
    if (!attributes) continue;
    const address = typeof attributes.address === "string" ? attributes.address : null;
    const name = typeof attributes.name === "string" ? attributes.name : "";
    if (!address || !name) continue;
    const volume = record(attributes.volume_usd);
    const fromName = feePctFromName(name);
    const fromAttribute = numberOrNull(attributes.pool_fee_percentage);
    pools.push({
      address,
      name,
      dexId: dexIdOf(relationships?.dex) ?? fallbackDexId ?? null,
      tvlUsd: numberOrNull(attributes.reserve_in_usd),
      volume24hUsd: numberOrNull(volume?.h24),
      feePct: fromName ?? (fromAttribute !== null && fromAttribute >= 0 && fromAttribute < 100 ? fromAttribute : null),
      baseTokenId: tokenId(relationships?.base_token),
      quoteTokenId: tokenId(relationships?.quote_token),
    });
  }
  return { pools, tokens };
}

function tokenKey(address: string): string {
  return address.toLowerCase();
}

export function isCoinbaseStock(token: GeckoToken): boolean {
  return STOCK_SYMBOL.test(token.symbol) && COINBASE_STOCK_ID.test(token.coingeckoCoinId ?? "");
}

export type AssembleInput = {
  pages: { body: unknown; fallbackDexId?: string }[];
  /** Lowercased token address → on-chain symbol. Missing key means that read did not run. */
  onchainSymbols: ReadonlyMap<string, string | null>;
  minTvlUsd: number;
};

/**
 * Keep pools whose stock token is a Coinbase tokenized stock on Aerodrome Slipstream or Uniswap v4.
 * A token whose on-chain symbol disagrees with the indexer is dropped.
 */
export function assembleListedPools(input: AssembleInput): ListedPool[] {
  const tokens = new Map<string, GeckoToken>();
  const raws: RawPool[] = [];
  for (const page of input.pages) {
    const parsed = parseGeckoPoolPage(page.body, page.fallbackDexId);
    for (const token of parsed.tokens) tokens.set(tokenKey(token.address), token);
    raws.push(...parsed.pools);
  }
  const byId = new Map<string, ListedPool>();
  for (const pool of raws) {
    const venue = venueForDex(pool.dexId);
    if (!venue || pool.tvlUsd === null || pool.tvlUsd < input.minTvlUsd) continue;
    const baseToken = resolveToken(tokens, pool.baseTokenId);
    const quoteToken = resolveToken(tokens, pool.quoteTokenId);
    if (!baseToken || !quoteToken) continue;
    const stock = isCoinbaseStock(baseToken) ? baseToken : isCoinbaseStock(quoteToken) ? quoteToken : null;
    const other = stock === baseToken ? quoteToken : stock === quoteToken ? baseToken : null;
    if (!stock || !other) continue;
    const onchain = input.onchainSymbols.get(tokenKey(stock.address));
    if (onchain && onchain !== stock.symbol) continue;
    const listed: ListedPool = {
      token: stock.symbol,
      tokenName: stock.name,
      tokenAddress: tokenKey(stock.address),
      quote: other.symbol,
      quoteAddress: tokenKey(other.address),
      venue,
      dexId: pool.dexId!,
      poolId: tokenKey(pool.address),
      feeTier: pool.feePct === null ? null : formatFeeTier(pool.feePct),
      feeTierPct: pool.feePct,
      tvlUsd: pool.tvlUsd,
      volume24hUsd: pool.volume24hUsd,
      volumeWindow: "24h",
      note: FEE_NOTE,
      verification: {
        indexer: "geckoterminal",
        coingeckoCoinId: stock.coingeckoCoinId!,
        onchainSymbol: onchain ?? null,
      },
    };
    const existing = byId.get(listed.poolId);
    if (!existing || listed.tvlUsd > existing.tvlUsd) byId.set(listed.poolId, listed);
  }
  return [...byId.values()].sort((left, right) =>
    left.token.localeCompare(right.token) || left.venue.localeCompare(right.venue) || right.tvlUsd - left.tvlUsd);
}

function resolveToken(tokens: Map<string, GeckoToken>, id: string | null): GeckoToken | null {
  if (!id) return null;
  const stripped = id.replace(/^base_/i, "");
  return tokens.get(tokenKey(stripped)) ?? tokens.get(id.toLowerCase()) ?? null;
}

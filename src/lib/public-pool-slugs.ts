/**
 * Locale-free public pool slug assignment. API routes and the JSON/OG feed import
 * this module so they never reach `src/i18n` through `public-pool-pages`.
 */
import { DEX_IDS, normalizeDexId } from "@/lib/dex/types";
import { venueListsPublicCryptoPools } from "@/lib/dex/ui";
import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { isPublicSeoPool } from "@/lib/pool-metrics/same-stock-pair";
import { STABLECOIN_BASES } from "@/lib/rwa-pairing";
import type { UnifiedPool } from "@/lib/unified-pools/model";

const SLUG_TOKEN = /[^a-z0-9]+/g;

/** Alphabetical symbol order would be hsol-sol; the public URL is /pools/sol-hsol. */
const PUBLIC_PAIR_BASE_OVERRIDES: Readonly<Record<string, string>> = {
  "hsol-sol": "sol-hsol", "hsol-wsol": "sol-hsol",
  "jupsol-sol": "sol-jupsol", "jupsol-wsol": "sol-jupsol",
};

/**
 * Slugs that are already public (or reserved) for a specific pool address. A pinned pool always takes its slug, in every
 * snapshot and however many pools of its pair, DEX or group are present, and its slug is reserved: when a pinned pool is
 * missing from a snapshot (a failed refresh), no sibling pool takes over its indexed URL.
 */
const PINNED_PUBLIC_SLUGS: Readonly<Record<string, string>> = {
  // Orca cbBTC/WBTC 1 bps (Wormhole WBTC) keeps the URL it had before the 5 bps pool arrived.
  "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72": "cbbtc-wbtc-orca",
  // Orca cbBTC/WBTC 5 bps (BitGo native WBTC).
  "32fJx2PJNBVHqTPwufmeTUystaEPmUQ2WhQXFoouiWHb": "cbbtc-wbtc-orca-5bps",
};

function symbolSlugToken(symbol: string): string {
  return symbol.toLowerCase().replace(SLUG_TOKEN, "") || "token";
}

/** Stable pair token, symbols sorted so A/B and B/A share one base (tsla-tslax, nvda-nvdaon). */
export function publicPoolPairBase(pool: Pick<UnifiedPool, "symbolA" | "symbolB">): string {
  const tokens = [symbolSlugToken(pool.symbolA), symbolSlugToken(pool.symbolB)].sort();
  const base = `${tokens[0]}-${tokens[1]}`;
  return PUBLIC_PAIR_BASE_OVERRIDES[base] ?? base;
}

/** Brand token of the canonical DEX id (raydium-clmm → raydium). Unknown ids still use the first kebab segment. */
export function publicDexSlug(protocol: string): string {
  const canonical = normalizeDexId(protocol);
  const id = canonical ?? protocol.toLowerCase().replace(SLUG_TOKEN, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return id.split("-")[0] || "dex";
}

function protocolPriority(protocol: string): number {
  const canonical = normalizeDexId(protocol);
  return canonical ? DEX_IDS.indexOf(canonical) : DEX_IDS.length + 1;
}

function addressSlugPart(address: string): string {
  const raw = address.replace(/^0x/i, "").toLowerCase().replace(SLUG_TOKEN, "");
  return raw.slice(-6) || "pool";
}

/** Integer tiers stay `25bps`. A fraction keeps hundredths (`0.5` → `0p5bps`) so it cannot share `1bps`. */
function feeSlugPart(pool: Pick<UnifiedPool, "feeTierBps" | "poolAddress">): string {
  const bps = pool.feeTierBps;
  if (typeof bps === "number" && Number.isFinite(bps) && bps >= 0) {
    const shown = Math.round(bps * 100) / 100;
    const text = Number.isInteger(shown) ? String(shown) : shown.toFixed(2).replace(/0+$/, "").replace(".", "p");
    return `${text}bps`;
  }
  return addressSlugPart(pool.poolAddress);
}

/**
 * Stable public slugs for every pool in a snapshot. The unsuffixed pair slug (e.g. tsla-tslax) is given only to the
 * unique pool of the highest-priority registered DEX for that pair; other DEXes get a registry-derived suffix
 * (tsla-tslax-meteora). Same-DEX fee-tier collisions use a fee suffix. Ranking never changes a slug.
 */
export function assignPublicPoolSlugs(pools: readonly UnifiedPool[], reserved: Iterable<string> = []): Map<string, string> {
  const byBase = new Map<string, UnifiedPool[]>();
  for (const pool of pools) {
    const base = publicPoolPairBase(pool);
    const list = byBase.get(base);
    if (list) list.push(pool);
    else byBase.set(base, [pool]);
  }

  const slugs = new Map<string, string>();
  // Every pinned slug is reserved for its pool, present in this snapshot or not.
  const used = new Set<string>([...Object.values(PINNED_PUBLIC_SLUGS), ...reserved]);
  const take = (pool: UnifiedPool, candidate: string) => {
    let slug = candidate;
    if (used.has(slug)) slug = `${candidate}-${addressSlugPart(pool.poolAddress)}`;
    let n = 2;
    while (used.has(slug)) {
      slug = `${candidate}-${addressSlugPart(pool.poolAddress)}-${n}`;
      n += 1;
    }
    used.add(slug);
    slugs.set(pool.key, slug);
  };

  // Pinned pools take their slug first; the reservation above keeps every other pool's candidate (plain, DEX or fee
  // suffixed) off it.
  for (const pool of pools) {
    const pinned = PINNED_PUBLIC_SLUGS[pool.poolAddress];
    if (pinned) slugs.set(pool.key, pinned);
  }

  for (const [base, allGroup] of [...byBase.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const group = allGroup.filter((pool) => !slugs.has(pool.key));
    if (group.length === 0) continue;
    if (group.length === 1) {
      take(group[0]!, base);
      continue;
    }
    const byProtocol = new Map<string, UnifiedPool[]>();
    for (const pool of group) {
      const id = normalizeDexId(pool.protocol) ?? pool.protocol;
      const list = byProtocol.get(id);
      if (list) list.push(pool);
      else byProtocol.set(id, [pool]);
    }
    const protocols = [...byProtocol.keys()].sort((a, b) => protocolPriority(a) - protocolPriority(b) || a.localeCompare(b));
    const preferred = protocols[0]!;
    const unsuffixedProtocol = (byProtocol.get(preferred)?.length ?? 0) === 1 ? preferred : null;
    for (const id of protocols) {
      const members = byProtocol.get(id)!;
      const dex = publicDexSlug(id);
      if (members.length === 1) {
        const pool = members[0]!;
        take(pool, id === unsuffixedProtocol ? base : `${base}-${dex}`);
        continue;
      }
      for (const pool of [...members].sort((a, b) => a.key.localeCompare(b.key))) {
        take(pool, `${base}-${dex}-${feeSlugPart(pool)}`);
      }
    }
  }
  return slugs;
}

/** Pools that may appear on /pools/{slug}, the SSR table, the sitemap and public JSON-LD. */
export function seoPublicPools(snapshot: HomepagePoolsSnapshot | null): HomepagePool[] {
  return snapshot ? snapshot.pools.filter(isPublicSeoPool) : [];
}

function cashSymbol(symbol: string): boolean {
  return STABLECOIN_BASES.has(symbol.trim().toUpperCase());
}

/** BTC and ETH wraps that Base lists as same-asset crypto. Mixed pairs (LBTC/WETH) do not qualify. */
const BASE_SAME_ASSET_UNDERLYING: Readonly<Record<string, "BTC" | "ETH">> = {
  LBTC: "BTC", CBBTC: "BTC", TBTC: "BTC", WBTC: "BTC", BTC: "BTC",
  WETH: "ETH", CBETH: "ETH", WSTETH: "ETH", ETH: "ETH",
};

function baseSameAssetUnderlying(symbol: string): "BTC" | "ETH" | null {
  return BASE_SAME_ASSET_UNDERLYING[symbol.trim().toUpperCase()] ?? null;
}

/** Listed Base same-asset crypto pools (LBTC/cbBTC, cbETH/WETH, …). Cash and mixed-asset pairs stay off. */
export function isPublicBaseListedPool(pool: Pick<HomepagePool, "protocol" | "symbolA" | "symbolB">): boolean {
  if (!venueListsPublicCryptoPools(pool.protocol)) return false;
  if (cashSymbol(pool.symbolA) || cashSymbol(pool.symbolB)) return false;
  const left = baseSameAssetUnderlying(pool.symbolA);
  const right = baseSameAssetUnderlying(pool.symbolB);
  return left !== null && left === right;
}

/** SEO pools plus listed Base crypto pools that have public pages and the JSON/OG feed. */
export function isListedPublicPool(pool: HomepagePool): boolean {
  return isPublicSeoPool(pool) || isPublicBaseListedPool(pool);
}

export function listedPublicPools(pools: readonly HomepagePool[]): HomepagePool[] {
  return pools.filter(isListedPublicPool);
}

/**
 * SEO slugs first, then Base slugs against that reserved set, so adding Base cannot
 * rename an existing `/pools/{slug}` URL (Solana cbBTC/WBTC keeps `cbbtc-wbtc`).
 */
export function assignListedPublicPoolSlugs(pools: readonly HomepagePool[]): Map<string, string> {
  const listed = listedPublicPools(pools);
  const seo = listed.filter(isPublicSeoPool);
  const base = listed.filter((pool) => !isPublicSeoPool(pool));
  const slugs = assignPublicPoolSlugs(seo);
  for (const [key, slug] of assignPublicPoolSlugs(base, slugs.values())) slugs.set(key, slug);
  return slugs;
}

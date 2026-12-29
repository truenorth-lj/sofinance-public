import { describe, expect, it } from "vitest";
import { HIGHEST_RANGE_APR_7D_HELP } from "@/lib/apr-labels/copy";
import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { CBBTC_MINT, HSOL_MINT, JUPSOL_MINT, NATIVE_SOL_MINT, USDC_MINT, USDT_MINT, WBTC_NATIVE_MINT, WBTC_PORTAL_MINT } from "@/lib/rwa-allowlist";
import { PUBLIC_POOLS_H1, publicPoolRows } from "@/lib/public-pools-table";
import {
  PUBLIC_POOL_APR_LABEL,
  assignPublicPoolSlugs,
  findPublicPoolPageModel,
  localizedPoolPageModel,
  listPublicPoolPageModels,
  poolSitemapEntries,
  publicDexSlug,
  publicPoolJsonLd,
  publicPoolMetadata,
  publicPoolDetailHrefs,
  publicPoolPageModel,
  publicPoolPairBase,
} from "./public-pool-pages";
import { poolPairLabel } from "./pool-names";

const pool = (extra: Partial<HomepagePool> & Pick<HomepagePool, "key" | "protocol" | "poolAddress" | "symbolA" | "symbolB">): HomepagePool => ({
  chain: "solana",
  pairLabel: `${extra.symbolA}/${extra.symbolB}`,
  nameA: extra.symbolA,
  nameB: extra.symbolB,
  mintA: `${extra.symbolA}-mint`,
  mintB: `${extra.symbolB}-mint`,
  feeTierBps: 25,
  tvlUsd: 50_000,
  volume24hUsd: 2_000,
  poolFeeApr24hPct: 12,
  ...extra,
});

describe("public pool slugs", () => {
  it("uses alphabetically sorted symbol tokens (tsla-tslax, nvda-nvdaon)", () => {
    expect(publicPoolPairBase({ symbolA: "TSLAx", symbolB: "TSLA" })).toBe("tsla-tslax");
    expect(publicPoolPairBase({ symbolA: "TSLA", symbolB: "TSLAx" })).toBe("tsla-tslax");
    expect(publicPoolPairBase({ symbolA: "NVDA", symbolB: "NVDAon" })).toBe("nvda-nvdaon");
    expect(publicPoolPairBase({ symbolA: "SOL", symbolB: "hSOL" })).toBe("sol-hsol");
    expect(publicPoolPairBase({ symbolA: "hSOL", symbolB: "SOL" })).toBe("sol-hsol");
    expect(publicPoolPairBase({ symbolA: "WSOL", symbolB: "hSOL" })).toBe("sol-hsol");
    expect(publicDexSlug("raydium-clmm")).toBe("raydium");
    expect(publicDexSlug("meteora-dlmm")).toBe("meteora");
    expect(publicDexSlug("uniswap-v4-rhc")).toBe("uniswap");
  });

  it("gives the unsuffixed slug to the unique highest-priority DEX and suffixes the others", () => {
    const ray = pool({ key: "solana:tsla-raydium", protocol: "raydium-clmm", poolAddress: "tsla-raydium", symbolA: "TSLAx", symbolB: "TSLA" });
    const met = pool({ key: "solana:tsla-meteora", protocol: "meteora-dlmm", poolAddress: "tsla-meteora", symbolA: "TSLAx", symbolB: "TSLA" });
    const nvda = pool({ key: "robinhood:0xnvda", chain: "robinhood", protocol: "uniswap-v4-rhc", poolAddress: "0xnvda", symbolA: "NVDA", symbolB: "NVDAon", feeTierBps: null });
    const slugs = assignPublicPoolSlugs([ray, met, nvda]);
    expect(slugs.get(ray.key)).toBe("tsla-tslax");
    expect(slugs.get(met.key)).toBe("tsla-tslax-meteora");
    expect(slugs.get(nvda.key)).toBe("nvda-nvdaon");
    expect(new Set(slugs.values()).size).toBe(3);
  });

  it("is stable when APR ranking would swap which pool is listed first", () => {
    const ray = pool({ key: "solana:tsla-raydium", protocol: "raydium-clmm", poolAddress: "AddrRay", symbolA: "TSLAx", symbolB: "TSLA", tvlUsd: 10_000 });
    const met = pool({ key: "solana:tsla-meteora", protocol: "meteora-dlmm", poolAddress: "AddrMet", symbolA: "TSLAx", symbolB: "TSLA", tvlUsd: 90_000 });
    const forward = assignPublicPoolSlugs([ray, met]);
    const reverse = assignPublicPoolSlugs([met, ray]);
    expect(Object.fromEntries(forward)).toEqual(Object.fromEntries(reverse));
    expect(forward.get(ray.key)).toBe("tsla-tslax");
    expect(forward.get(met.key)).toBe("tsla-tslax-meteora");
  });

  it("does not give the unsuffixed slug away when the preferred DEX has two fee tiers", () => {
    const ray25 = pool({ key: "solana:tsla-ray-25", protocol: "raydium-clmm", poolAddress: "ray25", symbolA: "TSLAx", symbolB: "TSLA", feeTierBps: 25 });
    const ray100 = pool({ key: "solana:tsla-ray-100", protocol: "raydium-clmm", poolAddress: "ray100", symbolA: "TSLAx", symbolB: "TSLA", feeTierBps: 100 });
    const met = pool({ key: "solana:tsla-met", protocol: "meteora-dlmm", poolAddress: "met", symbolA: "TSLAx", symbolB: "TSLA" });
    const slugs = assignPublicPoolSlugs([ray25, ray100, met]);
    expect(slugs.get(ray25.key)).toBe("tsla-tslax-raydium-25bps");
    expect(slugs.get(ray100.key)).toBe("tsla-tslax-raydium-100bps");
    expect(slugs.get(met.key)).toBe("tsla-tslax-meteora");
    expect([...slugs.values()]).not.toContain("tsla-tslax");
    expect(new Set(slugs.values()).size).toBe(3);
  });

  it("keeps a fractional fee tier off the integer tier's slug", () => {
    const half = pool({ key: "solana:spcx-half", protocol: "byreal-clmm", poolAddress: "half", symbolA: "SPCX", symbolB: "SPCXx", feeTierBps: 0.5 });
    const one = pool({ key: "solana:spcx-one", protocol: "byreal-clmm", poolAddress: "one", symbolA: "SPCX", symbolB: "SPCXx", feeTierBps: 1 });
    const slugs = assignPublicPoolSlugs([half, one]);
    expect(slugs.get(half.key)).toBe("spcx-spcxx-byreal-0p5bps");
    expect(slugs.get(one.key)).toBe("spcx-spcxx-byreal-1bps");
  });
});

describe("public pool page models", () => {
  const ray = pool({ key: "solana:tsla-raydium", protocol: "raydium-clmm", poolAddress: "tsla-raydium", symbolA: "TSLAx", symbolB: "TSLA" });
  const met = pool({ key: "solana:tsla-meteora", protocol: "meteora-dlmm", poolAddress: "tsla-meteora", symbolA: "TSLAx", symbolB: "TSLA" });
  const snapshot: HomepagePoolsSnapshot = {
    pools: [ray, met],
    apr7d: { [ray.key]: 10.5, [met.key]: 12 },
    updated: [],
  };

  it("looks up a page by slug and returns null for an unknown slug", () => {
    const page = findPublicPoolPageModel(snapshot, "tsla-tslax");
    expect(page?.title).toBe("TSLAx / TSLA pool on Raydium CLMM");
    expect(page?.path).toBe("/pools/tsla-tslax");
    expect(page?.dex).toBe("Raydium CLMM");
    expect(page?.apr7d).toBe("10.50%");
    expect(page?.openInAppHref).toBe("/pools?openPool=tsla-raydium");
    expect(findPublicPoolPageModel(snapshot, "not-a-pool")).toBeNull();
    expect(findPublicPoolPageModel(null, "tsla-tslax")).toBeNull();
  });

  it("emits sitemap entries for every pool slug", () => {
    const entries = poolSitemapEntries(snapshot, "2026-11-20T00:00:00.000Z");
    expect(entries.map((entry) => entry.path).sort()).toEqual(["/pools/tsla-tslax", "/pools/tsla-tslax-meteora"]);
    expect(entries.every((entry) => entry.changeFrequency === "daily" && entry.lastModified === "2026-11-20T00:00:00.000Z")).toBe(true);
    expect(poolSitemapEntries(null, "2026-11-20T00:00:00.000Z")).toEqual([]);
  });

  it("builds unique metadata, breadcrumbs, and copy that uses 7d APR once", () => {
    const page = findPublicPoolPageModel(snapshot, "tsla-tslax-meteora")!;
    expect(poolPairLabel(page.pool, " / ")).toBe("TSLAx / TSLA");
    expect(page.pairLabel).toBe("TSLAx / TSLA");
    expect(page.metaTitle).toBe("TSLAx / TSLA pool on Meteora DLMM, 25 bps (Solana)");
    expect(page.metaDescription.length).toBeLessThanOrEqual(155);
    expect(page.metaDescription).toContain("Fees not guaranteed");
    expect(page.aprHelp).toBe(HIGHEST_RANGE_APR_7D_HELP);
    const metadata = publicPoolMetadata(page);
    expect(metadata.alternates).toEqual({ canonical: "/pools/tsla-tslax-meteora" });
    expect(metadata.description).toBe(page.metaDescription);
    expect(metadata.openGraph?.images).toEqual([expect.objectContaining({ url: "/pools/tsla-tslax-meteora/opengraph-image", width: 1200, height: 630 })]);
    const json = publicPoolJsonLd(page);
    const graph = json["@graph"] as { "@type": string; itemListElement?: { name: string; item: string }[] }[];
    const types = graph.map((node) => node["@type"]);
    expect(types).toEqual(["WebPage", "BreadcrumbList"]);
    const crumbs = graph.find((node) => node["@type"] === "BreadcrumbList")?.itemListElement ?? [];
    expect(crumbs[0]?.item).toBe("https://sofinancelab.xyz");
    expect(crumbs[1]).toMatchObject({ name: PUBLIC_POOLS_H1, item: "https://sofinancelab.xyz/pools" });
    expect(crumbs[2]).toMatchObject({
      name: page.title,
      item: "https://sofinancelab.xyz/pools/tsla-tslax-meteora",
    });
    const blob = `${page.title}\n${page.metaDescription}\n${JSON.stringify(json)}`;
    // metadata may mention the 7-day window without using the "7d APR" phrase
    expect(blob).not.toContain(PUBLIC_POOL_APR_LABEL);
    expect(listPublicPoolPageModels(snapshot)).toHaveLength(2);
  });

  it("does not list or look up the USDC/USDT pool, and leaves stock slugs in the sitemap", () => {
    const stable = pool({
      key: "solana:usdc-usdt",
      protocol: "raydium-clmm",
      poolAddress: "usdc-usdt-pool",
      symbolA: "USDC",
      symbolB: "USDT",
      mintA: USDC_MINT,
      mintB: USDT_MINT,
    });
    const withStable: HomepagePoolsSnapshot = {
      pools: [...snapshot.pools, stable],
      apr7d: { ...snapshot.apr7d, [stable.key]: 40 },
      updated: [],
    };
    expect(findPublicPoolPageModel(withStable, "usdc-usdt")).toBeNull();
    expect(listPublicPoolPageModels(withStable).map((page) => page.slug).sort()).toEqual(["tsla-tslax", "tsla-tslax-meteora"]);
    expect(poolSitemapEntries(withStable, "2026-11-20T00:00:00.000Z").map((entry) => entry.path)).not.toContain("/pools/usdc-usdt");
    expect(poolSitemapEntries(withStable, "2026-11-20T00:00:00.000Z").map((entry) => entry.path).sort()).toEqual([
      "/pools/tsla-tslax",
      "/pools/tsla-tslax-meteora",
    ]);
    expect(publicPoolDetailHrefs(withStable)).toEqual({
      [ray.key]: "/pools/tsla-tslax",
      [met.key]: "/pools/tsla-tslax-meteora",
    });
    expect(publicPoolDetailHrefs(withStable)[stable.key]).toBeUndefined();
    expect(publicPoolDetailHrefs(null)).toEqual({});
  });

  it("shows the same 7d APR as the SSR table for a pool in the snapshot, and — only when that pool has no 7d value", () => {
    const sndk = pool({
      key: "solana:sndk-sndkx",
      protocol: "raydium-clmm",
      poolAddress: "sndk-pool",
      symbolA: "SNDKx",
      symbolB: "SNDK",
    });
    const antRay = pool({
      key: "solana:ant-antx",
      protocol: "raydium-clmm",
      poolAddress: "ant-raydium",
      symbolA: "ANTx",
      symbolB: "ANT",
    });
    const antMeteora = pool({
      key: "solana:ant-antx-meteora",
      protocol: "meteora-dlmm",
      poolAddress: "ant-meteora",
      symbolA: "ANT",
      symbolB: "ANTx",
    });
    const withApr: HomepagePoolsSnapshot = {
      pools: [...snapshot.pools, sndk, antRay, antMeteora],
      apr7d: { ...snapshot.apr7d, [sndk.key]: 81.28, [antRay.key]: 13.68 },
      updated: [],
    };
    const rows = publicPoolRows(withApr);
    const sndkRow = rows.find((row) => row.href === "/pools/sndk-sndkx");
    const antRow = rows.find((row) => row.href === "/pools/ant-antx-meteora");
    const antRayRow = rows.find((row) => row.href === "/pools/ant-antx");
    const sndkPage = findPublicPoolPageModel(withApr, "sndk-sndkx");
    const antPage = findPublicPoolPageModel(withApr, "ant-antx-meteora");
    const antRayPage = findPublicPoolPageModel(withApr, "ant-antx");
    expect(antRayRow?.apr7d).toBe("13.68%");
    expect(antRayPage?.apr7d).toBe("13.68%");
    expect(sndkRow?.apr7d).toBe("81.28%");
    expect(sndkPage?.apr7d).toBe("81.28%");
    expect(sndkPage?.apr7d).toBe(sndkRow?.apr7d);
    expect(antRow?.apr7d).toBe("—");
    expect(antPage?.apr7d).toBe("—");
    expect(antPage?.apr7d).toBe(antRow?.apr7d);
  });

  it("includes the fee in the document title so same-pair fee tiers stay unique", () => {
    const one = pool({ key: "solana:spcx-1", protocol: "raydium-clmm", poolAddress: "spcx-1", symbolA: "SPCXx", symbolB: "SPCX", feeTierBps: 1 });
    const five = pool({ key: "solana:spcx-5", protocol: "raydium-clmm", poolAddress: "spcx-5", symbolA: "SPCXx", symbolB: "SPCX", feeTierBps: 5 });
    const onePage = publicPoolPageModel(one, 10, "spcx-spcxx-raydium-1bps");
    const fivePage = publicPoolPageModel(five, 11, "spcx-spcxx-raydium-5bps");
    expect(onePage.metaTitle).toBe("SPCXx / SPCX pool on Raydium CLMM, 1 bps (Solana)");
    expect(fivePage.metaTitle).toBe("SPCXx / SPCX pool on Raydium CLMM, 5 bps (Solana)");
    expect(onePage.metaTitle).not.toBe(fivePage.metaTitle);
    expect(onePage.feeTier).toBe("1 bps");
    expect(fivePage.feeTier).toBe("5 bps");
  });

  it("omits the fee from the document title when the fee tier is missing", () => {
    const rhc = pool({
      key: "robinhood:0xspcx",
      chain: "robinhood",
      protocol: "uniswap-v4-rhc",
      poolAddress: "0xspcx",
      symbolA: "SPCX",
      symbolB: "SPCXon",
      pairLabel: "SPCX/SPCXon",
      feeTierBps: null,
    });
    const page = publicPoolPageModel(rhc, 9, "spcx-spcxon");
    expect(page.pairLabel).toBe("SPCX / SPCXon");
    expect(page.title).toBe("SPCX / SPCXon pool on Uniswap v4");
    expect(page.metaTitle).toBe("SPCX / SPCXon pool on Uniswap v4 (Robinhood Chain)");
    expect(page.feeTier).toBe("—");
    expect(page.metaDescription.length).toBeLessThanOrEqual(155);
  });

  it("uses pairLabel order even when symbolA/symbolB are flipped, and matches the SSR table card", () => {
    const flipped = pool({
      key: "solana:tsla-flipped",
      protocol: "raydium-clmm",
      poolAddress: "tsla-flipped",
      symbolA: "TSLA",
      symbolB: "TSLAx",
      pairLabel: "TSLAx/TSLA",
      feeTierBps: 5,
    });
    const snap: HomepagePoolsSnapshot = { pools: [flipped], apr7d: { [flipped.key]: 8 }, updated: [] };
    const page = findPublicPoolPageModel(snap, "tsla-tslax")!;
    const row = publicPoolRows(snap)[0];
    expect(page.pairLabel).toBe("TSLAx / TSLA");
    expect(row?.pairLabel).toBe(page.pairLabel);
    expect(page.feeTier).toBe("5 bps");
    expect(row?.feeTier).toBe(page.feeTier);
  });

  it("keeps every pool-page pairLabel equal to the SSR table card, with descriptions at most 155 characters", () => {
    const pages = listPublicPoolPageModels(snapshot);
    const rows = publicPoolRows(snapshot);
    expect(pages.length).toBe(rows.length);
    for (const page of pages) {
      const row = rows.find((item) => item.key === page.pool.key);
      expect(row?.pairLabel, page.slug).toBe(page.pairLabel);
      expect(page.metaDescription.length, page.metaDescription).toBeLessThanOrEqual(155);
    }
  });
});

describe("SOL / hSOL public SEO pages", () => {
  const ray = pool({
    key: "solana:sol-hsol-raydium",
    protocol: "raydium-clmm",
    poolAddress: "51V5bAPGaz3vj4SiJeoLGNzAQNxGr4Vps8gSBKmSZx71",
    symbolA: "SOL",
    symbolB: "hSOL",
    mintA: NATIVE_SOL_MINT,
    mintB: HSOL_MINT,
    feeTierBps: 1,
  });
  const met = pool({
    key: "solana:sol-hsol-meteora",
    protocol: "meteora-dlmm",
    poolAddress: "6a7EnjAoiRBbminKkWPdytMFFf5ogjLutqwpvAVyZ89j",
    symbolA: "hSOL",
    symbolB: "SOL",
    mintA: HSOL_MINT,
    mintB: NATIVE_SOL_MINT,
    feeTierBps: 1,
  });
  const stable = pool({
    key: "solana:usdc-usdt",
    protocol: "raydium-clmm",
    poolAddress: "usdc-usdt-pool",
    symbolA: "USDC",
    symbolB: "USDT",
    mintA: USDC_MINT,
    mintB: USDT_MINT,
  });
  const snap: HomepagePoolsSnapshot = {
    pools: [ray, met, stable],
    apr7d: { [ray.key]: 20, [met.key]: 15 },
    updated: [],
  };

  it("publishes /pools/sol-hsol for Raydium and suffixes Meteora, and keeps USDC/USDT off the public pages", () => {
    expect(assignPublicPoolSlugs([ray, met]).get(ray.key)).toBe("sol-hsol");
    expect(assignPublicPoolSlugs([ray, met]).get(met.key)).toBe("sol-hsol-meteora");
    const page = findPublicPoolPageModel(snap, "sol-hsol")!;
    expect(page.path).toBe("/pools/sol-hsol");
    expect(page.pairLabel).toBe("SOL / hSOL");
    expect(findPublicPoolPageModel(snap, "sol-hsol-meteora")?.path).toBe("/pools/sol-hsol-meteora");
    expect(findPublicPoolPageModel(snap, "hsol-sol")).toBeNull();
    expect(findPublicPoolPageModel(snap, "usdc-usdt")).toBeNull();
    expect(poolSitemapEntries(snap, "2026-11-26T00:00:00.000Z").map((entry) => entry.path).sort()).toEqual([
      "/pools/sol-hsol",
      "/pools/sol-hsol-meteora",
    ]);
  });

  it("uses LST copy that avoids banned words and the same-stock phrasing", () => {
    const page = findPublicPoolPageModel(snap, "sol-hsol")!;
    expect(page.metaDescription.length).toBeLessThanOrEqual(155);
    expect(page.metaDescription).toContain("liquidity pool");
    expect(page.metaDescription).not.toContain("same-stock");
    expect(page.metaTitle).not.toMatch(/same-stock/i);
    const json = publicPoolJsonLd(page);
    const graph = json["@graph"] as { "@type": string; itemListElement?: { name: string }[] }[];
    const crumbs = graph.find((node) => node["@type"] === "BreadcrumbList")?.itemListElement ?? [];
    expect(crumbs[1]?.name).toBe(PUBLIC_POOLS_H1);
    expect(crumbs[1]?.name).toBe("Liquidity pools");
    expect(JSON.stringify(json)).not.toMatch(/same-stock/i);
    expect(page.metaDescription).not.toMatch(/backtest|\bearn\b|\byield\b|\bAPY\b|guaranteed|open source/i);
  });
});

describe("curated Orca Whirlpool pools (LJ 2026-11-30)", () => {
  const NVDA_BACKPACK = "NVDAVuiB7hwd3m5Wa1JuHNovPaPG6BH1QNztbKFxNjv", NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
  const existing = [
    pool({ key: "solana:ray-nvda", protocol: "raydium-clmm", poolAddress: "FjUosHray", symbolA: "NVDA", symbolB: "NVDAx", mintA: NVDA_BACKPACK, mintB: NVDAX }),
    pool({ key: "solana:met-nvda", protocol: "meteora-dlmm", poolAddress: "NvdaMet", symbolA: "NVDAx", symbolB: "NVDA", mintA: NVDAX, mintB: NVDA_BACKPACK }),
    pool({ key: "solana:ray-btc", protocol: "raydium-clmm", poolAddress: "8GuXrPq6", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT, feeTierBps: 1 }),
    pool({ key: "solana:met-btc", protocol: "meteora-dlmm", poolAddress: "BtcMet", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT, feeTierBps: 1 }),
    pool({ key: "solana:ray-hsol", protocol: "raydium-clmm", poolAddress: "51V5bAPG", symbolA: "SOL", symbolB: "hSOL", mintA: NATIVE_SOL_MINT, mintB: HSOL_MINT, feeTierBps: 1 }),
    pool({ key: "solana:ray-stable", protocol: "raydium-clmm", poolAddress: "BZtgQEyS", symbolA: "USDC", symbolB: "USDT", mintA: USDC_MINT, mintB: USDT_MINT, feeTierBps: 1 }),
  ];
  const orca = [
    pool({ key: "solana:orca-nvda", protocol: "orca-whirlpool", poolAddress: "45wDxVxF", symbolA: "NVDA", symbolB: "NVDAx", mintA: NVDA_BACKPACK, mintB: NVDAX, feeTierBps: 4, adaptiveFee: true }),
    pool({ key: "solana:orca-btc", protocol: "orca-whirlpool", poolAddress: "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT, feeTierBps: 1 }),
    pool({ key: "solana:orca-jupsol", protocol: "orca-whirlpool", poolAddress: "DtYKbQEL", symbolA: "SOL", symbolB: "JupSOL", mintA: NATIVE_SOL_MINT, mintB: JUPSOL_MINT, feeTierBps: 1 }),
    pool({ key: "solana:orca-stable", protocol: "orca-whirlpool", poolAddress: "4fuUiYxT", symbolA: "USDC", symbolB: "USDT", mintA: USDC_MINT, mintB: USDT_MINT, feeTierBps: 1 }),
  ];

  it("never changes an existing slug, and gives the Orca pools registry-suffixed slugs (sol-jupsol unsuffixed)", () => {
    const before = assignPublicPoolSlugs(existing);
    const after = assignPublicPoolSlugs([...existing, ...orca]);
    for (const row of existing) expect(after.get(row.key), row.key).toBe(before.get(row.key));
    expect(Object.fromEntries(orca.map((row) => [row.key, after.get(row.key)]))).toEqual({
      "solana:orca-nvda": "nvda-nvdax-orca",
      "solana:orca-btc": "cbbtc-wbtc-orca",
      "solana:orca-jupsol": "sol-jupsol",
      "solana:orca-stable": "usdc-usdt-orca",
    });
    expect(publicPoolPairBase({ symbolA: "JupSOL", symbolB: "WSOL" })).toBe("sol-jupsol");
  });

  it("publishes pages for NVDA/NVDAx, cbBTC/WBTC and SOL/JupSOL on Orca; USDC/USDT stays off the public pages", () => {
    const snap: HomepagePoolsSnapshot = { pools: [...existing, ...orca], apr7d: {}, updated: [] };
    const paths = poolSitemapEntries(snap, "2026-11-30T00:00:00.000Z").map((entry) => entry.path);
    expect(paths).toEqual(expect.arrayContaining(["/pools/nvda-nvdax-orca", "/pools/cbbtc-wbtc-orca", "/pools/sol-jupsol"]));
    expect(paths).not.toContain("/pools/usdc-usdt-orca");
    expect(findPublicPoolPageModel(snap, "usdc-usdt-orca")).toBeNull();
    const jupsol = findPublicPoolPageModel(snap, "sol-jupsol")!;
    expect(jupsol.pairLabel).toBe("SOL / JupSOL");
    expect(jupsol.metaDescription).not.toMatch(/same-stock/i);
    for (const slug of ["nvda-nvdax-orca", "cbbtc-wbtc-orca", "sol-jupsol"]) {
      const page = findPublicPoolPageModel(snap, slug)!;
      expect(page.dex, slug).toBe("Orca");
      expect(page.metaDescription.length).toBeLessThanOrEqual(155);
      // "Fees not guaranteed." is the one allowed use of that word.
      expect(`${page.metaTitle} ${page.metaDescription}`.replace("Fees not guaranteed.", "")).not.toMatch(/backtest|\bearn\b|\byield\b|\bAPY\b|guaranteed|open source/i);
    }
  });

  it("shows NVDA/NVDAx's adaptive fee tier as its base fee; the title and the other pools keep the plain tier", () => {
    const snap: HomepagePoolsSnapshot = { pools: [...existing, ...orca], apr7d: {}, updated: [] };
    const nvda = findPublicPoolPageModel(snap, "nvda-nvdax-orca")!;
    expect(nvda.feeTier).toBe("4 bps base (adaptive)");
    expect(nvda.metaTitle).toMatch(/ pool on Orca, 4 bps \(Solana\)$/);
    expect(findPublicPoolPageModel(snap, "sol-jupsol")!.feeTier).toBe("1 bps");
    const zh = localizedPoolPageModel(nvda, "zh-hans");
    expect(zh.feeTier).toBe("4 bps 基础费率（动态）");
    expect(zh.metaTitle).toContain("4 bps（Solana）");
    expect(publicPoolRows(snap).find((row) => row.pairLabel === nvda.pairLabel && row.dex === "Orca")!.feeTier).toBe("4 bps base (adaptive)");
  });
});

describe("cbBTC / WBTC public SEO pages", () => {
  const ray = pool({
    key: "solana:cbbtc-wbtc-raydium",
    protocol: "raydium-clmm",
    poolAddress: "8GuXrPq6deS1ZzNXYmBjVZ5P48cAmKGrhhpdAn2FURPC",
    symbolA: "cbBTC",
    symbolB: "WBTC",
    mintA: CBBTC_MINT,
    mintB: WBTC_PORTAL_MINT,
    feeTierBps: 1,
  });
  const met = pool({
    key: "solana:cbbtc-wbtc-meteora",
    protocol: "meteora-dlmm",
    poolAddress: "53oyyjgybx6dH7i5aGeKfBUi3xPJQDeBkaENPri57x2H",
    symbolA: "cbBTC",
    symbolB: "WBTC",
    mintA: CBBTC_MINT,
    mintB: WBTC_PORTAL_MINT,
    feeTierBps: 1,
  });
  const stable = pool({
    key: "solana:usdc-usdt",
    protocol: "raydium-clmm",
    poolAddress: "usdc-usdt-pool",
    symbolA: "USDC",
    symbolB: "USDT",
    mintA: USDC_MINT,
    mintB: USDT_MINT,
  });
  const snap: HomepagePoolsSnapshot = {
    pools: [ray, met, stable],
    apr7d: { [ray.key]: 5, [met.key]: 8 },
    updated: [],
  };

  it("publishes /pools/cbbtc-wbtc for Raydium and suffixes Meteora, in the sitemap like the LST pools", () => {
    expect(publicPoolPairBase({ symbolA: "cbBTC", symbolB: "WBTC" })).toBe("cbbtc-wbtc");
    expect(publicPoolPairBase({ symbolA: "WBTC", symbolB: "cbBTC" })).toBe("cbbtc-wbtc");
    expect(assignPublicPoolSlugs([ray, met]).get(ray.key)).toBe("cbbtc-wbtc");
    expect(assignPublicPoolSlugs([ray, met]).get(met.key)).toBe("cbbtc-wbtc-meteora");
    const page = findPublicPoolPageModel(snap, "cbbtc-wbtc")!;
    expect(page.path).toBe("/pools/cbbtc-wbtc");
    expect(page.pairLabel).toBe("cbBTC / WBTC");
    expect(page.dex).toBe("Raydium CLMM");
    expect(page.apr7d).toContain("5");
    const meteora = findPublicPoolPageModel(snap, "cbbtc-wbtc-meteora")!;
    expect(meteora.path).toBe("/pools/cbbtc-wbtc-meteora");
    expect(meteora.dex).toBe("Meteora DLMM");
    expect(findPublicPoolPageModel(snap, "usdc-usdt")).toBeNull();
    expect(poolSitemapEntries(snap, "2026-11-26T00:00:00.000Z").map((entry) => entry.path).sort()).toEqual([
      "/pools/cbbtc-wbtc",
      "/pools/cbbtc-wbtc-meteora",
    ]);
    expect(publicPoolDetailHrefs(snap)).toEqual({
      [ray.key]: "/pools/cbbtc-wbtc",
      [met.key]: "/pools/cbbtc-wbtc-meteora",
    });
    expect(publicPoolRows(snap).map((row) => row.href).sort()).toEqual(["/pools/cbbtc-wbtc", "/pools/cbbtc-wbtc-meteora"]);
  });

  it("does not list a pool with the same symbols on a look-alike mint", () => {
    const lookAlike = pool({
      key: "solana:cbbtc-wbtc-lookalike",
      protocol: "raydium-clmm",
      poolAddress: "cbbtc-lookalike-pool",
      symbolA: "cbBTC",
      symbolB: "WBTC",
      mintA: CBBTC_MINT,
      mintB: "WBTCLookAlike1111111111111111111111111111111",
    });
    expect(listPublicPoolPageModels({ pools: [lookAlike], apr7d: {}, updated: [] })).toEqual([]);
  });

  it("uses neutral copy that avoids banned words, fee claims and the same-stock phrasing", () => {
    for (const slug of ["cbbtc-wbtc", "cbbtc-wbtc-meteora"]) {
      const page = findPublicPoolPageModel(snap, slug)!;
      expect(page.metaDescription.length).toBeLessThanOrEqual(155);
      expect(page.metaDescription).toContain("liquidity pool");
      expect(page.metaDescription).toBe(
        `cbBTC / WBTC liquidity pool on ${page.dex} (Solana): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fee income can vary.`,
      );
      expect(page.metaTitle).toContain("cbBTC / WBTC pool on");
      expect(page.metaDescription).not.toMatch(/same-stock|stock/i);
      expect(page.metaTitle).not.toMatch(/same-stock|stock/i);
      expect(page.metaDescription).not.toMatch(/backtest|\bearn\b|\byield\b|\bAPY\b|guaranteed|open source/i);
      expect(page.scaledUiFair).toBeNull();
      const json = publicPoolJsonLd(page);
      expect(JSON.stringify(json)).not.toMatch(/same-stock|stock/i);
      expect(JSON.stringify(json)).not.toMatch(/backtest|\bearn\b|\byield\b|\bAPY\b|guaranteed|open source/i);
      expect(publicPoolMetadata(page).title).toBeTruthy();
    }
  });
});

describe("second Orca cbBTC/WBTC pool (BitGo WBTC, 5 bps) (LJ 2026-12-07)", () => {
  const orcaBtc1 = pool({ key: "solana:orca-btc-1bps", protocol: "orca-whirlpool", poolAddress: "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT, feeTierBps: 1 });
  const orcaBtc5 = pool({ key: "solana:orca-btc-5bps", protocol: "orca-whirlpool", poolAddress: "32fJx2PJNBVHqTPwufmeTUystaEPmUQ2WhQXFoouiWHb", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_NATIVE_MINT, feeTierBps: 5, adaptiveFee: true });
  const orcaJup = pool({ key: "solana:orca-jupsol", protocol: "orca-whirlpool", poolAddress: "DtYKbQELgMZ3ihFUrCcCs9gy4djcUuhwgR7UpxVpP2Tg", symbolA: "SOL", symbolB: "JupSOL", mintA: NATIVE_SOL_MINT, mintB: JUPSOL_MINT, feeTierBps: 1 });
  const met = pool({ key: "solana:met-btc", protocol: "meteora-dlmm", poolAddress: "BtcMet", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT, feeTierBps: 1 });
  const ray = pool({ key: "solana:ray-btc", protocol: "raydium-clmm", poolAddress: "8GuXrPq6", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT, feeTierBps: 1 });
  const rows = [ray, met, orcaBtc1, orcaBtc5, orcaJup];

  it("keeps the published cbbtc-wbtc-orca URL on the 1 bps pool; the 5 bps pool takes the fee suffix", () => {
    const before = assignPublicPoolSlugs([ray, met, orcaBtc1]);
    expect(before.get(orcaBtc1.key)).toBe("cbbtc-wbtc-orca");
    const after = assignPublicPoolSlugs(rows);
    for (const row of [ray, met, orcaBtc1, orcaJup]) expect(after.get(row.key), row.key).toBe(before.get(row.key) ?? "sol-jupsol");
    expect(after.get(orcaBtc1.key)).toBe("cbbtc-wbtc-orca");
    expect(after.get(orcaBtc5.key)).toBe("cbbtc-wbtc-orca-5bps");
    // Row order never changes who keeps the URL.
    expect(assignPublicPoolSlugs([orcaBtc5, orcaBtc1, met, ray]).get(orcaBtc1.key)).toBe("cbbtc-wbtc-orca");
  });

  it("pins the 5 bps pool to cbbtc-wbtc-orca-5bps wherever it appears, even alone in its group, DEX or snapshot", () => {
    expect(assignPublicPoolSlugs([orcaBtc5]).get(orcaBtc5.key)).toBe("cbbtc-wbtc-orca-5bps");
    expect(assignPublicPoolSlugs([ray, orcaBtc5]).get(orcaBtc5.key)).toBe("cbbtc-wbtc-orca-5bps");
    expect(assignPublicPoolSlugs([ray, met, orcaBtc5]).get(orcaBtc5.key)).toBe("cbbtc-wbtc-orca-5bps");
    expect(assignPublicPoolSlugs([orcaBtc5, orcaJup]).get(orcaJup.key)).toBe("sol-jupsol");
  });

  it("does not let the 5 bps pool take /pools/cbbtc-wbtc-orca when the 1 bps pool is missing from the snapshot", () => {
    for (const snapshotRows of [[ray, met, orcaBtc5], [orcaBtc5, ray, met], [ray, orcaBtc5]]) {
      const slugs = assignPublicPoolSlugs(snapshotRows);
      expect(slugs.get(orcaBtc5.key)).not.toBe("cbbtc-wbtc-orca");
      expect(slugs.get(ray.key)).toBe("cbbtc-wbtc");
    }
    expect(assignPublicPoolSlugs([ray, met, orcaBtc5]).get(met.key)).toBe("cbbtc-wbtc-meteora");
    const snap: HomepagePoolsSnapshot = { pools: [ray, met, orcaBtc5], apr7d: {}, updated: [] };
    expect(findPublicPoolPageModel(snap, "cbbtc-wbtc-orca")).toBeNull();
    expect(findPublicPoolPageModel(snap, "cbbtc-wbtc-orca-5bps")?.pool.poolAddress).toBe(orcaBtc5.poolAddress);
  });

  it("keeps a pinned slug away from an unpinned pool of the same pair, DEX and fee, which gets an address suffix", () => {
    const other = pool({ key: "solana:orca-btc-other", protocol: "orca-whirlpool", poolAddress: "Zz9OtherOrcaCbbtcWbtcPoolAddress000000000000x", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_NATIVE_MINT, feeTierBps: 1 });
    for (const snapshotRows of [[other, orcaBtc5, ray], [orcaBtc5, ray, other], [ray, orcaBtc1, other, orcaBtc5]]) {
      const slugs = assignPublicPoolSlugs(snapshotRows);
      expect(slugs.get(orcaBtc5.key)).toBe("cbbtc-wbtc-orca-5bps");
      expect(slugs.get(other.key)).toMatch(/^cbbtc-wbtc-orca-[a-z0-9]+$/);
      expect(slugs.get(other.key)).not.toBe("cbbtc-wbtc-orca-5bps");
      expect(new Set(slugs.values()).size).toBe(slugs.size);
    }
    expect(assignPublicPoolSlugs([ray, orcaBtc1, other, orcaBtc5]).get(orcaBtc1.key)).toBe("cbbtc-wbtc-orca");
  });

  it("publishes public pages (sitemap included) for the 5 bps pool, with neutral copy and the adaptive tier as a base fee", () => {
    const snap: HomepagePoolsSnapshot = { pools: rows, apr7d: {}, updated: [] };
    const paths = poolSitemapEntries(snap, "2026-12-07T00:00:00.000Z").map((entry) => entry.path);
    expect(paths).toEqual(expect.arrayContaining(["/pools/cbbtc-wbtc-orca", "/pools/cbbtc-wbtc-orca-5bps", "/pools/sol-jupsol"]));
    const btc5 = findPublicPoolPageModel(snap, "cbbtc-wbtc-orca-5bps")!;
    expect(btc5).toMatchObject({ pairLabel: "cbBTC / WBTC", dex: "Orca", feeTier: "5 bps base (adaptive)" });
    expect(btc5.metaTitle).toBe("cbBTC / WBTC pool on Orca, 5 bps (Solana)");
    for (const page of [btc5]) {
      expect(page.metaDescription).toContain("liquidity pool");
      expect(page.metaDescription).not.toMatch(/same-stock|stock/i);
      expect(`${page.metaTitle} ${page.metaDescription}`).not.toMatch(/backtest|\bearn\b|\byield\b|\bAPY\b|guaranteed|open source/i);
    }
  });

  it("labels the two WBTC mints differently on their pages (by mint, not symbol) and keeps the slugs apart", () => {
    const snap: HomepagePoolsSnapshot = { pools: rows, apr7d: {}, updated: [] };
    const wormhole = findPublicPoolPageModel(snap, "cbbtc-wbtc-orca")!;
    const native = findPublicPoolPageModel(snap, "cbbtc-wbtc-orca-5bps")!;
    expect(wormhole.pairLabel).toBe(native.pairLabel);
    expect(wormhole.tokens).toBe("cbBTC: Coinbase Wrapped BTC · WBTC: Wrapped BTC (Wormhole)");
    expect(native.tokens).toBe("cbBTC: Coinbase Wrapped BTC · WBTC: Wrapped BTC (BitGo native)");
    expect(wormhole.pool.mintB).toBe(WBTC_PORTAL_MINT);
    expect(native.pool.mintB).toBe(WBTC_NATIVE_MINT);
    expect(wormhole.openInAppHref).not.toBe(native.openInAppHref);
    expect(findPublicPoolPageModel(snap, "sol-jupsol")!.tokens).toBeNull();
  });
});

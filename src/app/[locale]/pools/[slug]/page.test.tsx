import { type ReactElement } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { USDC_MINT, USDT_MINT } from "@/lib/rwa-allowlist";

const { notFound, loadHomepagePoolsSnapshot } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  loadHomepagePoolsSnapshot: vi.fn(),
}));

vi.mock("next/navigation", () => ({ notFound, usePathname: () => "/pools/tsla-tslax" }));
vi.mock("@/lib/homepage-pools-snapshot", () => ({ loadHomepagePoolsSnapshot }));
vi.mock("@/components/public-pool-page-fallback", () => ({ PublicPoolPageFallback: () => null }));

import { POOLS_COPY } from "@/lib/pools-copy";
import PublicPoolSlugPage, { dynamicParams, generateMetadata, generateStaticParams } from "./page";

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

const snapshot: HomepagePoolsSnapshot = {
  pools: [
    pool({ key: "solana:tsla-raydium", protocol: "raydium-clmm", poolAddress: "tsla-raydium", symbolA: "TSLAx", symbolB: "TSLA" }),
    pool({ key: "solana:tsla-meteora", protocol: "meteora-dlmm", poolAddress: "tsla-meteora", symbolA: "TSLAx", symbolB: "TSLA" }),
    pool({ key: "solana:usdc-usdt", protocol: "raydium-clmm", poolAddress: "usdc-usdt-pool", symbolA: "USDC", symbolB: "USDT", mintA: USDC_MINT, mintB: USDT_MINT }),
  ],
  apr7d: { "solana:tsla-raydium": 10, "solana:tsla-meteora": 11, "solana:usdc-usdt": 40 },
  updated: [],
};

describe("/pools/[slug]", () => {
  beforeEach(() => {
    notFound.mockClear();
    loadHomepagePoolsSnapshot.mockReset();
    loadHomepagePoolsSnapshot.mockResolvedValue(snapshot);
    vi.stubEnv("NEXT_PUBLIC_REOWN_PROJECT_ID", "test-reown-id");
  });

  it("keeps dynamicParams on so slugs missing from generateStaticParams still 200", () => {
    expect(dynamicParams).toBe(true);
  });

  it("prebuilds the snapshot slugs and 404s an unknown slug", async () => {
    const params = await generateStaticParams();
    expect(params.map((row) => row.slug).sort()).toEqual(["tsla-tslax", "tsla-tslax-meteora"]);
    expect(params.map((row) => row.slug)).not.toContain("usdc-usdt");
    await expect(PublicPoolSlugPage({ params: Promise.resolve({ slug: "not-a-pool" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
    notFound.mockClear();
    await expect(PublicPoolSlugPage({ params: Promise.resolve({ slug: "usdc-usdt" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
    await expect(generateMetadata({ params: Promise.resolve({ slug: "usdc-usdt" }) })).resolves.toEqual({ title: "Pool not found" });
    await expect(generateMetadata({ params: Promise.resolve({ slug: "not-a-pool" }) })).resolves.toEqual({ title: "Pool not found" });
  });

  it("404s every unknown slug in en and zh-hans, including reserved misses, and still renders a listed pool", async () => {
    for (const slug of ["cbeth-weth", "usdc-usdt", "nonexistent-slug-zz", "nvda-nvdax"]) {
      notFound.mockClear();
      await expect(PublicPoolSlugPage({ params: Promise.resolve({ slug, locale: "en" }) })).rejects.toThrow("NEXT_NOT_FOUND");
      expect(notFound).toHaveBeenCalled();
      notFound.mockClear();
      await expect(PublicPoolSlugPage({ params: Promise.resolve({ slug, locale: "zh-hans" }) })).rejects.toThrow("NEXT_NOT_FOUND");
      expect(notFound).toHaveBeenCalled();
    }
    notFound.mockClear();
    const html = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax", locale: "en" }) }) as ReactElement);
    expect(html).toContain("TSLAx / TSLA");
    expect(html).toContain("10.00%");
    expect(notFound).not.toHaveBeenCalled();
    const src = readFileSync(resolve("src/app/[locale]/pools/[slug]/page.tsx"), "utf8");
    expect(src).not.toMatch(/noStore|unstable_noStore/);
    expect(src).toContain('export const dynamic = "force-dynamic"');
    expect(src).toContain("notFound()");
  });

  it("does not call a missing snapshot Pool not found, and leaves a resolved page on the ISR cache", async () => {
    loadHomepagePoolsSnapshot.mockResolvedValue(null);
    await expect(generateMetadata({ params: Promise.resolve({ slug: "spcx-spcxx-byreal" }) })).resolves.toEqual({
      title: POOLS_COPY.en.meta.title,
      description: POOLS_COPY.en.meta.description,
    });
    await PublicPoolSlugPage({ params: Promise.resolve({ slug: "spcx-spcxx-byreal" }) });
    expect(notFound).not.toHaveBeenCalled();
    loadHomepagePoolsSnapshot.mockResolvedValue(snapshot);
    const html = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax" }) }) as ReactElement);
    expect(html).toContain("TSLAx / TSLA");
  });

  it("shows a fresh APR as current, labels a delayed snapshot, and hides an expired snapshot as —", async () => {
    const fresh = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax" }) }) as ReactElement);
    expect(fresh).toContain("10.00%");
    expect(fresh).not.toContain("Data delayed");

    loadHomepagePoolsSnapshot.mockResolvedValue({ ...snapshot, apr7dDelayed: { "solana:tsla-raydium": true } });
    const delayed = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax" }) }) as ReactElement);
    expect(delayed).toContain("10.00%");
    expect(delayed).toContain("Data delayed");

    loadHomepagePoolsSnapshot.mockResolvedValue({ ...snapshot, apr7d: { "solana:tsla-meteora": 11 } });
    const expired = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax" }) }) as ReactElement);
    expect(expired).toContain("7d APR");
    expect(expired).toContain("—");
    expect(expired).not.toContain("10.00%");
    expect(expired).not.toContain("223.65%");
  });

  it("server-renders unique metadata, H1, JSON-LD breadcrumbs and facts under a Reown id", async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: "tsla-tslax" }) });
    expect(metadata.alternates?.canonical).toBe("/pools/tsla-tslax");
    expect(String(metadata.description)).toContain("Fees not guaranteed");
    const tree = await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax" }) }) as ReactElement;
    const html = renderToStaticMarkup(tree);
    expect(html).toContain("application/ld+json");
    expect(html).toContain("BreadcrumbList");
    expect(html).toContain("WebPage");
    expect(html).toContain("TSLAx / TSLA pool on Raydium CLMM");
    expect(html).toContain("7d APR");
    expect(html.split("7d APR")).toHaveLength(2);
    expect(html).toContain("10.00%");
    expect(html).not.toContain("<!--$!-->");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("skips generateStaticParams when every 7d APR failed to load, so deploys do not prerender all dashes", async () => {
    loadHomepagePoolsSnapshot.mockResolvedValue({ ...snapshot, apr7d: {} });
    expect(await generateStaticParams()).toEqual([]);
    const html = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax" }) }) as ReactElement);
    expect(html).toContain("7d APR");
    expect(html).toContain("—");
    expect(html).not.toContain("10.00%");
  });

  it("prerenders only slugs with a ready 7d APR when the map is partial; a genuine miss still renders — with 200", async () => {
    loadHomepagePoolsSnapshot.mockResolvedValue({
      ...snapshot,
      apr7d: { "solana:tsla-meteora": 11 },
    });
    const params = await generateStaticParams();
    expect(params.map((row) => row.slug)).toEqual(["tsla-tslax-meteora"]);
    expect(params.map((row) => row.slug)).not.toContain("tsla-tslax");
    const missing = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax" }) }) as ReactElement);
    const ready = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax-meteora" }) }) as ReactElement);
    expect(missing).toContain("7d APR");
    expect(missing).toContain("—");
    expect(missing).not.toContain("10.00%");
    expect(ready).toContain("11.00%");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("resolves /pools/spcx-spcxx-byreal from a snapshot that includes the Byreal SPCX pool", async () => {
    const byreal = pool({
      key: "solana:7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN",
      protocol: "byreal-clmm",
      poolAddress: "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN",
      symbolA: "SPCX",
      symbolB: "SPCXx",
      pairLabel: "SPCXx/SPCX",
      nameA: "SpaceX - Backpack Securities",
      nameB: "SpaceX xStock",
      mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
      mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
      feeTierBps: 0.5,
    });
    const raydium = pool({
      key: "solana:raydium-spcx",
      protocol: "raydium-clmm",
      poolAddress: "raydium-spcx",
      symbolA: "SPCX",
      symbolB: "SPCXx",
      pairLabel: "SPCXx/SPCX",
      mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
      mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
    });
    loadHomepagePoolsSnapshot.mockResolvedValue({
      pools: [raydium, byreal],
      apr7d: { "solana:7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN": 8.5, "solana:raydium-spcx": 9 },
      updated: [],
    });
    const params = await generateStaticParams();
    expect(params.map((row) => row.slug)).toContain("spcx-spcxx-byreal");
    const html = renderToStaticMarkup(await PublicPoolSlugPage({ params: Promise.resolve({ slug: "spcx-spcxx-byreal" }) }) as ReactElement);
    expect(html).toContain("Byreal");
    expect(html).toContain("SPCXx / SPCX");
    expect(html).toContain("0.5 bps");
    expect(html).toContain("7d APR");
    expect(html).toContain("8.50%");
    expect(html).toContain("Calculate");
    expect(html).toContain("Open position");
    expect(html).toContain("openPool=7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("applies ?amount= and ?preset= on the pool page preview and carries them on the Open link", async () => {
    const html = renderToStaticMarkup(await PublicPoolSlugPage({
      params: Promise.resolve({ slug: "tsla-tslax" }),
      searchParams: Promise.resolve({ amount: "50", preset: "TIGHT" }),
    }) as ReactElement);
    expect(html).toContain('data-testid="pool-page-inline-amount"');
    expect(html).toContain('value="50"');
    expect(html).toContain("openPool=tsla-raydium");
    expect(html).toContain("amount=50");
    expect(html).toContain("preset=tight");
  });

  it("keeps metadata, canonical and JSON-LD, uses the app header, and does not wrap the page in Providers", async () => {
    const src = readFileSync(resolve("src/app/[locale]/pools/[slug]/page.tsx"), "utf8");
    expect(src).toContain("generateMetadata");
    expect(src).toContain("publicPoolMetadata");
    expect(src).toContain("publicPoolJsonLd");
    expect(src).toContain("serializeJsonLd");
    expect(src).not.toContain("Providers");
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: "tsla-tslax" }) });
    expect(metadata.alternates?.canonical).toBe("/pools/tsla-tslax");
    expect(metadata.title).toBeTruthy();
    const tree = await PublicPoolSlugPage({ params: Promise.resolve({ slug: "tsla-tslax" }) }) as ReactElement;
    const html = renderToStaticMarkup(tree);
    expect(html).toContain("application/ld+json");
    expect(html).toContain("BreadcrumbList");
    expect(html).toContain("WebPage");
    const headerNav = html.match(/<nav[^>]*aria-label="App"[\s\S]*?<\/nav>/);
    expect(headerNav?.[0]).toContain("Pools");
    expect(headerNav?.[0]).toContain("Portfolio");
    expect(headerNav?.[0]).toContain("AI agents");
    expect(headerNav?.[0]).not.toContain("Learn");
    expect(headerNav?.[0]).not.toContain("Blog");
    expect(html).toContain('data-testid="nav-wallets"');
    expect(html).not.toContain('data-testid="home-wallet"');
    expect(html).not.toContain("ConnectionProvider");
    expect(html).not.toContain("WalletProvider");
  });
});

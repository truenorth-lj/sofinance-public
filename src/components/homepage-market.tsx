"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { TOP_POOLS_ANCHOR_ID } from "@/lib/homepage-pools";
import { homepageCopy } from "@/lib/homepage-copy";
import { useHomepageCopy } from "@/lib/use-homepage-copy";
import { useLocale } from "@/i18n/locale-context";
import { localizedHref } from "@/i18n/links";
import { GUIDE_ROUTES } from "@/lib/public-urls";
import type { HomepageStocks } from "@/lib/stock-market/public";
import { StockCards, useHomepageStocks } from "./stocks/stock-cards";
import { HomepageTopPools, useHomepagePools } from "./homepage-pools-table";
import { HomepageFeeEstimator } from "./homepage-fee-estimator";

const EN = homepageCopy("en");
export const HERO_H1 = EN.hero.h1;
export const HERO_SUBLINE = EN.hero.subline;
export const HERO_SEE_POOLS = EN.hero.seePools;
export const HERO_HOW_IT_WORKS = EN.hero.howItWorks;
export const HERO_TRUST = EN.hero.trust;

const primaryBtn =
  "inline-flex h-12 items-center justify-center rounded-full bg-lemon px-6 text-sm font-semibold text-ink outline-none transition-colors hover:bg-[#fff27f] focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]";
const secondaryBtn =
  "inline-flex h-12 items-center justify-center rounded-full border border-white/30 px-6 text-sm font-semibold text-cream outline-none transition-colors hover:border-cream focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]";

/**
 * The homepage between the header and the footer: the hero, the top-5 pools block, then Top Gainers / Top Stocks.
 */
export function HomepageMarketView({ initialPools = null, initialStocks = null, detailHrefs }: {
  initialPools?: HomepagePoolsSnapshot | null; initialStocks?: HomepageStocks | null;
  detailHrefs?: Readonly<Record<string, string>>;
}) {
  const stocks = useHomepageStocks(initialStocks);
  const pools = useHomepagePools(initialPools);
  const copy = useHomepageCopy();
  const locale = useLocale();

  return <>
    <div className="mx-auto max-w-[1280px] px-3 sm:px-5">
      <section data-testid="landing-hero" className="relative isolate px-1 pb-6 pt-8 text-center sm:pb-8 sm:pt-10">
        <h1 className="mx-auto text-[clamp(2rem,4.5vw,3.5rem)] font-medium leading-[1.02] tracking-[-0.045em] text-cream">
          {copy.hero.h1Lead}<span className="text-lemon">{copy.hero.h1Emphasis}</span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-balance text-sm leading-6 text-cream/70 sm:max-w-3xl sm:text-base sm:leading-7">
          {copy.hero.subline}
        </p>
        {/* SP-2: no-wallet estimate, above the two buttons (which stay as they are). */}
        <HomepageFeeEstimator pools={pools.pools} apr={pools.apr} apr7d={pools.apr7d} group={pools.group} />
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <a href={`#${TOP_POOLS_ANCHOR_ID}`} className={primaryBtn} data-testid="hero-see-pools">{copy.hero.seePools}</a>
          <Link href={localizedHref(GUIDE_ROUTES.whatIsSameStock, locale)} className={secondaryBtn} data-testid="hero-how-it-works">{copy.hero.howItWorks}</Link>
        </div>
        <ul data-testid="hero-trust" className="mx-auto mt-5 px-1 text-center text-sm leading-6 text-smoke">
          {copy.hero.trust.map((item, i) => (
            <li key={item.id} className="inline">
              {i > 0 ? <span className="select-none" aria-hidden="true"> · </span> : null}
              <Link href={localizedHref(item.href, locale)} className="underline decoration-white/25 underline-offset-4 transition-colors hover:text-cream hover:decoration-cream">
                {item.text}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <HomepageTopPools data={pools} detailHrefs={detailHrefs} />

      <StockCards stocks={stocks} />
    </div>
  </>;
}

/** Renders the view (client-only: inside the landing page's Suspense). */
export function HomepageMarket(props: { initialPools?: HomepagePoolsSnapshot | null; initialStocks?: HomepageStocks | null; detailHrefs?: Readonly<Record<string, string>> }) {
  // Kept so this tree still suspends on `useSearchParams` (the landing page's prerendered fallback is HomepageMarketView).
  useSearchParams();
  return <HomepageMarketView {...props} />;
}

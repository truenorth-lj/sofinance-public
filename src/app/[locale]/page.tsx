import { LandingPage } from "@/components/landing-page";
import { paramsLocale } from "@/i18n/params";
import { homepageCopy } from "@/lib/homepage-copy";
import { loadHomepagePoolsSnapshot } from "@/lib/homepage-pools-snapshot";
import { loadHomepageStocks } from "@/lib/stock-market/homepage";
import { homeJsonLd, serializeJsonLd } from "@/lib/json-ld";
import { pageMetadata } from "@/lib/seo";

/**
 * ISR: the prerendered homepage (with both chains' pool snapshot and its "Updated … UTC" time in the HTML) is
 * regenerated at most every 15 minutes, on traffic only, from saved snapshots (each chain's list and its pools' 7-day APRs). The
 * client still refreshes the table from the CDN-cached `/api/rwa-pairs` and `/api/protocol-pools` after load.
 */
export const revalidate = 900; // keep equal to HOMEPAGE_POOLS_REVALIDATE_SECONDS

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const locale = await paramsLocale(params);
  const copy = homepageCopy(locale);
  return pageMetadata({ title: copy.meta.title, absoluteTitle: true, description: copy.meta.description, path: "/", locale });
}

export default async function Home({ params }: { params: Params }) {
  const locale = await paramsLocale(params);
  const [initialPools, initialStocks] = await Promise.all([loadHomepagePoolsSnapshot(), loadHomepageStocks()]);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(homeJsonLd(locale)) }} />
      <LandingPage locale={locale} initialPools={initialPools} initialStocks={initialStocks} />
    </>
  );
}

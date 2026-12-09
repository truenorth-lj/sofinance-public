import { unstable_noStore as noStore } from "next/cache";
import { notFound } from "next/navigation";
import { PublicPoolPage } from "@/components/public-pool-page";
import { PublicPoolPageFallback } from "@/components/public-pool-page-fallback";
import { aprLookupFrom, snapshotFailedToLoadAprs } from "@/lib/homepage-pools";
import { loadHomepagePoolsSnapshot } from "@/lib/homepage-pools-snapshot";
import { serializeJsonLd } from "@/lib/json-ld";
import { poolsCopy } from "@/lib/pools-copy";
import { isLocale, type Locale } from "@/i18n/config";
import {
  findPublicPoolPageModel,
  localizedPoolPageModel,
  listPublicPoolPageModels,
  publicPoolJsonLd,
  publicPoolMetadata,
} from "@/lib/public-pool-pages";

/** Same window as the cached homepage / /pools snapshot. No per-request RPC. */
export const revalidate = 900;
export const dynamicParams = true;

type PageProps = { params: Promise<{ slug: string; locale?: string }> };

async function modelFor(params: PageProps["params"]) {
  const { slug, locale: raw = "en" } = await params;
  const locale: Locale = isLocale(raw) ? raw : "en";
  const snapshot = await loadHomepagePoolsSnapshot();
  const found = findPublicPoolPageModel(snapshot, slug);
  const snapshotMissing = snapshot === null;
  // A loaded snapshot that lacks this slug is a 404. Opt that response out of the 900s ISR cache so a miss
  // during the first regeneration (for example a discovery timeout) is not served until the next window.
  if (!snapshotMissing && !found) noStore();
  return { locale, slug, snapshotMissing, model: found && localizedPoolPageModel(found, locale) };
}

export async function generateStaticParams() {
  const snapshot = await loadHomepagePoolsSnapshot();
  // If the build-time APR fetch failed entirely, do not prerender every slug with "—".
  // dynamicParams + ISR will fill each page on first request once the snapshot cache is warm.
  // (Calling noStore() here would mark the whole route per-request dynamic.)
  if (snapshotFailedToLoadAprs(snapshot)) return [];
  // A partial APR map must not prerender the missing slugs with "—"; those pages would stay
  // stale until the next ISR refresh. Only slugs with a ready 7d APR are prerendered;
  // the rest (including genuine misses like ant-antx-meteora) fill on first request.
  const lookup = snapshot ? aprLookupFrom(snapshot.apr7d) : () => null;
  return listPublicPoolPageModels(snapshot)
    .filter((page) => lookup(page.pool) !== null)
    .map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: PageProps) {
  const { locale, snapshotMissing, model } = await modelFor(params);
  // The client fallback can still resolve the slug when the snapshot failed to load.
  if (snapshotMissing) {
    const copy = poolsCopy(locale);
    return { title: copy.meta.title, description: copy.meta.description };
  }
  if (!model) return { title: "Pool not found" };
  return publicPoolMetadata(model, locale);
}

export default async function PublicPoolSlugPage({ params }: PageProps) {
  const { locale, slug, snapshotMissing, model } = await modelFor(params);
  if (model) {
    return (
      <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(publicPoolJsonLd(model, locale)) }} />
        <PublicPoolPage model={model} locale={locale} />
      </>
    );
  }
  // The snapshot failed entirely (store down, or a build with no gateway). The client resolves the slug from
  // the same pool sources as /pools. A loaded snapshot that simply lacks the slug stays a 404.
  if (!snapshotMissing) notFound();
  return <PublicPoolPageFallback slug={slug} locale={locale} />;
}

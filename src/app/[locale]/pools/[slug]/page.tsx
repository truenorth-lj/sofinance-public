import { connection } from "next/server";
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
  // Request-time render: ISR stale-while-revalidate would otherwise serve a days-old APR on the first visit.
  // `connection()` waits for the incoming request without the Next.js 16 DYNAMIC_SERVER_USAGE 500.
  await connection();
  const { slug, locale: raw = "en" } = await params;
  const locale: Locale = isLocale(raw) ? raw : "en";
  const snapshot = await loadHomepagePoolsSnapshot();
  const found = findPublicPoolPageModel(snapshot, slug);
  const snapshotMissing = snapshot === null;
  const model = found && localizedPoolPageModel(found, locale);
  const aprDelayed = !!model && model.apr7d !== "—" && snapshot?.apr7dDelayed?.[model.pool.key] === true;
  return { locale, slug, snapshotMissing, model, aprDelayed };
}

export async function generateStaticParams() {
  const snapshot = await loadHomepagePoolsSnapshot();
  // If the build-time APR fetch failed entirely, do not prerender every slug with "—".
  // dynamicParams + ISR will fill each page on first request once the snapshot cache is warm.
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
  const { locale, slug, snapshotMissing, model, aprDelayed } = await modelFor(params);
  if (model) {
    return (
      <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(publicPoolJsonLd(model, locale)) }} />
        <PublicPoolPage model={model} locale={locale} aprDelayed={aprDelayed} />
      </>
    );
  }
  // The snapshot failed entirely (store down, or a build with no gateway). The client resolves the slug from
  // the same pool sources as /pools. A loaded snapshot that simply lacks the slug stays a 404.
  if (!snapshotMissing) notFound();
  return <PublicPoolPageFallback slug={slug} locale={locale} />;
}

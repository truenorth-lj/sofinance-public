import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicPoolPage } from "@/components/public-pool-page";
import { PublicPoolPageFallback } from "@/components/public-pool-page-fallback";
import { aprLookupFrom, snapshotFailedToLoadAprs } from "@/lib/homepage-pools";
import { loadPublicListedSnapshot } from "@/lib/public-pools-snapshot";
import { serializeJsonLd } from "@/lib/json-ld";
import { parsePoolPreviewParams } from "@/lib/pool-preview-params";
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
/** Request-time render: ISR must not serve a days-old APR, and this route must not be statically generated. */
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string; locale?: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

async function modelFor(params: PageProps["params"]) {
  const { slug, locale: raw = "en" } = await params;
  const locale: Locale = isLocale(raw) ? raw : "en";
  const snapshot = await loadPublicListedSnapshot();
  const found = findPublicPoolPageModel(snapshot, slug);
  const snapshotMissing = snapshot === null;
  const model = found && localizedPoolPageModel(found, locale);
  const aprDelayed = !!model && model.apr7d !== "—" && snapshot?.apr7dDelayed?.[model.pool.key] === true;
  return { locale, slug, snapshotMissing, model, aprDelayed };
}

export async function generateStaticParams() {
  const snapshot = await loadPublicListedSnapshot();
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

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, snapshotMissing, model } = await modelFor(params);
  // The client fallback can still resolve the slug when the snapshot failed to load.
  if (snapshotMissing) {
    const copy = poolsCopy(locale);
    return { title: copy.meta.title, description: copy.meta.description };
  }
  if (!model) return { title: "Pool not found" };
  return publicPoolMetadata(model, locale);
}

export default async function PublicPoolSlugPage({ params, searchParams = Promise.resolve({}) }: PageProps) {
  const { locale, slug, snapshotMissing, model, aprDelayed } = await modelFor(params);
  const preview = parsePoolPreviewParams(await searchParams);
  if (model) {
    return (
      <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(publicPoolJsonLd(model, locale)) }} />
        <PublicPoolPage model={model} locale={locale} aprDelayed={aprDelayed} preview={preview} />
      </>
    );
  }
  // The snapshot failed entirely (store down, or a build with no gateway). The client resolves the slug from
  // the same pool sources as /pools. A loaded snapshot that simply lacks the slug stays a 404.
  if (!snapshotMissing) notFound();
  return <PublicPoolPageFallback slug={slug} locale={locale} preview={preview} />;
}

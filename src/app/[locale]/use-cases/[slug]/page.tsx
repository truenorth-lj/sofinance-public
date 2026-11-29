import { notFound } from "next/navigation";
import { GuideArticle } from "@/components/guides/guide-article";
import { isLocale, type Locale } from "@/i18n/config";
import { guideBySlug, guidesOfKind, type GuidePage } from "@/lib/guides";
import { zhHansGuideBySlug, zhHansGuidesOfKind } from "@/lib/guides-zh-hans";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";
export const dynamicParams = false;

type Params = { locale: string; slug: string };

/** English: every use case. Chinese: only the translated ones (the proxy 404s the rest before they get here). */
export function generateStaticParams({ params }: { params: { locale: string } }) {
  const pages = params.locale === "zh-hans" ? zhHansGuidesOfKind("use-case") : guidesOfKind("use-case");
  return pages.map((page) => ({ slug: page.slug }));
}

function guideFor(locale: Locale, slug: string): GuidePage | undefined {
  return locale === "zh-hans" ? zhHansGuideBySlug("use-case", slug) : guideBySlug("use-case", slug);
}

async function resolve(params: Promise<Params>) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return null;
  const page = guideFor(locale, slug);
  return page ? { locale, page } : null;
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const found = await resolve(params);
  if (!found) return {};
  const { locale, page } = found;
  return pageMetadata({ title: page.metaTitle, description: page.metaDescription, path: page.path, locale });
}

export default async function UseCasePage({ params }: { params: Promise<Params> }) {
  const found = await resolve(params);
  if (!found) notFound();
  return <GuideArticle page={found.page} locale={found.locale} />;
}

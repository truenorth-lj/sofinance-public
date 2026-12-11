import { isLocale, type Locale } from "@/i18n/config";
import { guideBySlug, guidesOfKind, type GuideKind, type GuidePage } from "./guides";
import { zhHansGuideBySlug, zhHansGuidesOfKind } from "./guides-zh-hans";
import { pageMetadata } from "./seo";

/** Route params of `[locale]/<section>/[slug]` guide pages (`learn`, `use-cases`). */
export type GuideRouteParams = { locale: string; slug: string };

/** English: every guide of the kind. Chinese: only the translated ones (the proxy 404s the rest before they get here). */
export function guideStaticParams(kind: GuideKind, locale: string) {
  const pages = locale === "zh-hans" ? zhHansGuidesOfKind(kind) : guidesOfKind(kind);
  return pages.map((page) => ({ slug: page.slug }));
}

function guideFor(kind: GuideKind, locale: Locale, slug: string): GuidePage | undefined {
  return locale === "zh-hans" ? zhHansGuideBySlug(kind, slug) : guideBySlug(kind, slug);
}

/** The guide a request names, or null for an unknown locale or slug (the page then 404s). */
export async function resolveGuideRoute(kind: GuideKind, params: Promise<GuideRouteParams>) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return null;
  const page = guideFor(kind, locale, slug);
  return page ? { locale, page } : null;
}

export async function guideRouteMetadata(kind: GuideKind, params: Promise<GuideRouteParams>) {
  const found = await resolveGuideRoute(kind, params);
  if (!found) return {};
  const { locale, page } = found;
  return pageMetadata({ title: page.metaTitle, description: page.metaDescription, path: page.path, locale });
}

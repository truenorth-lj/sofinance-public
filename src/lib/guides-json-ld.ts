import { DEFAULT_LOCALE, LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { getT } from "@/i18n/server";
import { GUIDE_PAGES, GUIDES_PUBLISHED, GUIDES_UPDATED, LEARN_INDEX, guideAnswerText, type GuidePage } from "@/lib/guides";
import { ORGANIZATION_ID, type JsonLd } from "@/lib/json-ld";
import { CANONICAL_SITE_URL, GUIDE_ROUTES } from "@/lib/public-urls";

/**
 * Structured data for guide pages and the /learn index, from the same objects the pages render (so it always matches
 * what a reader sees), in the page's language. Server only: it reads the `guides` catalog, and `@/lib/guides` itself is
 * also imported by client components (the docs sidebar).
 */

/** Absolute URL of a locale-free path in `locale`. */
function localizedUrl(path: string, locale: Locale) {
  const localized = localizedPath(path, locale);
  return localized === "/" ? CANONICAL_SITE_URL : `${CANONICAL_SITE_URL}${localized}`;
}

/** Article + FAQPage + BreadcrumbList for one guide, in the page's language (`locale`: the page's, default English). */
export function guideJsonLd(page: GuidePage, locale: Locale = DEFAULT_LOCALE): JsonLd {
  const t = getT(locale, "guides");
  const url = localizedUrl(page.path, locale);
  const parent = page.kind === "pricing"
    ? { name: t("breadcrumbPricing"), path: GUIDE_ROUTES.fees }
    : { name: t("breadcrumbLearn"), path: GUIDE_ROUTES.learn };
  const breadcrumbs = [
    { "@type": "ListItem", position: 1, name: t("breadcrumbHome"), item: CANONICAL_SITE_URL },
    { "@type": "ListItem", position: 2, name: parent.name, item: localizedUrl(parent.path, locale) },
    ...((page.path === parent.path) ? [] : [
      { "@type": "ListItem", position: 3, name: page.title, item: url },
    ]),
  ];
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: page.title,
        description: page.metaDescription,
        url,
        mainEntityOfPage: url,
        datePublished: GUIDES_PUBLISHED,
        dateModified: page.updated,
        image: `${CANONICAL_SITE_URL}/og.png`,
        inLanguage: LOCALE_HTML_LANG[locale],
        author: { "@id": ORGANIZATION_ID },
        publisher: { "@id": ORGANIZATION_ID },
        isPartOf: { "@id": `${CANONICAL_SITE_URL}/#website` },
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        url,
        mainEntity: page.qas.map((qa) => ({
          "@type": "Question",
          name: qa.question,
          acceptedAnswer: { "@type": "Answer", text: guideAnswerText(qa) },
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: breadcrumbs,
      },
    ],
  };
}

/** CollectionPage + ItemList + BreadcrumbList for the /learn index (guides already have Article JSON-LD). */
export function learnIndexJsonLd({
  locale = DEFAULT_LOCALE,
  name = LEARN_INDEX.metaTitle,
  description = LEARN_INDEX.metaDescription,
  pages = GUIDE_PAGES,
}: { locale?: Locale; name?: string; description?: string; pages?: readonly GuidePage[] } = {}): JsonLd {
  const t = getT(locale, "guides");
  const url = localizedUrl(LEARN_INDEX.path, locale);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#page`,
        name,
        description,
        url,
        datePublished: GUIDES_PUBLISHED,
        dateModified: GUIDES_UPDATED,
        inLanguage: LOCALE_HTML_LANG[locale],
        isPartOf: { "@id": `${CANONICAL_SITE_URL}/#website` },
        publisher: { "@id": ORGANIZATION_ID },
        mainEntity: {
          "@type": "ItemList",
          itemListElement: pages.map((page, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: page.title,
            item: localizedUrl(page.path, locale),
          })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: t("breadcrumbHome"), item: CANONICAL_SITE_URL },
          { "@type": "ListItem", position: 2, name: t("breadcrumbLearn"), item: url },
        ],
      },
    ],
  };
}

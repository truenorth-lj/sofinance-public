import { DEFAULT_LOCALE, LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { homepageCopy } from "@/lib/homepage-copy";
import { CANONICAL_SITE_URL } from "@/lib/public-urls";
import { SOCIAL_LINKS } from "@/lib/social-links";

export type JsonLd = Record<string, unknown>;

export const ORGANIZATION_ID = `${CANONICAL_SITE_URL}/#organization`;
const WEBSITE_ID = `${CANONICAL_SITE_URL}/#website`;

/** One Organization node (same @id everywhere, so search engines merge the blog's and the homepage's). */
function organizationJsonLd(): JsonLd {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: "SoFinance",
    url: CANONICAL_SITE_URL,
    logo: `${CANONICAL_SITE_URL}/icon-512.png`,
    sameAs: [SOCIAL_LINKS.x.href],
  };
}

/** Homepage graph: Organization + WebSite (+ SoftwareApplication). English output is unchanged when locale is omitted. */
export function homeJsonLd(locale: Locale = DEFAULT_LOCALE): JsonLd {
  const copy = homepageCopy(locale);
  const pageUrl = locale === DEFAULT_LOCALE ? CANONICAL_SITE_URL : `${CANONICAL_SITE_URL}${localizedPath("/", locale)}`;
  const software: JsonLd = {
    "@type": "SoftwareApplication",
    "@id": locale === DEFAULT_LOCALE ? `${CANONICAL_SITE_URL}/#software` : `${pageUrl}#software`,
    name: "SoFinance",
    url: pageUrl,
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    publisher: { "@id": ORGANIZATION_ID },
  };
  // zh omits the 0.10% offer line so this PR does not invent fee copy (LJ: 手续费不用额外写).
  if (copy.jsonLd.offerDescription) {
    software.offers = {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      description: copy.jsonLd.offerDescription,
    };
  }
  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationJsonLd(),
      {
        "@type": "WebSite",
        "@id": locale === DEFAULT_LOCALE ? WEBSITE_ID : `${pageUrl}#website`,
        url: pageUrl,
        name: "SoFinance",
        description: copy.jsonLd.websiteDescription,
        inLanguage: LOCALE_HTML_LANG[locale],
        publisher: { "@id": ORGANIZATION_ID },
      },
      software,
    ],
  };
}

/** Safe to drop into a <script type="application/ld+json"> body. */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

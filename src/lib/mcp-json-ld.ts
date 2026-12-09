import { DEFAULT_LOCALE, LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { getT } from "@/i18n/server";
import { ORGANIZATION_ID, type JsonLd } from "@/lib/json-ld";
import { CANONICAL_SITE_URL, MCP_ROUTE } from "@/lib/public-urls";

/**
 * Structured data for `/mcp`, from the same `mcp` catalog the page renders (name and description) and the shared
 * Home breadcrumb. No Offer: this page states no price. The current crumb stays "MCP" in both languages; the catalogs
 * do not translate that acronym.
 */
export function mcpJsonLd(locale: Locale = DEFAULT_LOCALE): JsonLd {
  const t = getT(locale, "mcp");
  const home = getT(locale, "guides");
  const url = `${CANONICAL_SITE_URL}${localizedPath(MCP_ROUTE, locale)}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        "@id": `${url}#software`,
        name: t("metaTitle"),
        description: t("metaDescription"),
        url,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Any",
        inLanguage: LOCALE_HTML_LANG[locale],
        publisher: { "@id": ORGANIZATION_ID },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: home("breadcrumbHome"), item: CANONICAL_SITE_URL },
          { "@type": "ListItem", position: 2, name: "MCP", item: url },
        ],
      },
    ],
  };
}

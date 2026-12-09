import { CoingeckoMcpPage } from "@/components/coingecko-mcp-page";
import { paramsLocale } from "@/i18n/params";
import { getT } from "@/i18n/server";
import { serializeJsonLd } from "@/lib/json-ld";
import { mcpJsonLd } from "@/lib/mcp-json-ld";
import { MCP_ROUTE } from "@/lib/public-urls";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const locale = await paramsLocale(params);
  const t = getT(locale, "mcp");
  return pageMetadata({
    title: t("metaTitle"),
    description: t("metaDescription"),
    path: MCP_ROUTE,
    absoluteTitle: true,
    locale,
  });
}

export default async function McpIntroPage({ params }: { params: Params }) {
  const locale = await paramsLocale(params);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(mcpJsonLd(locale)) }} />
      <CoingeckoMcpPage locale={locale} />
    </>
  );
}

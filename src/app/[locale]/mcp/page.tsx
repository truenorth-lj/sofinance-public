import { CoingeckoMcpPage } from "@/components/coingecko-mcp-page";
import { paramsLocale } from "@/i18n/params";
import { getT } from "@/i18n/server";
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
  return <CoingeckoMcpPage locale={await paramsLocale(params)} />;
}

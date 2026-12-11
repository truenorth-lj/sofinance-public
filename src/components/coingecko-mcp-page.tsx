import { InkShell } from "@/components/ink";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import type { Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { getT } from "@/i18n/server";
import { McpCodeCard } from "./coingecko-mcp/mcp-code-card";
import { McpCtaCard } from "./coingecko-mcp/mcp-cta-card";
import { McpHero } from "./coingecko-mcp/mcp-hero";
import { McpHowSection } from "./coingecko-mcp/mcp-how-section";
import { McpInstallCard } from "./coingecko-mcp/mcp-install-card";
import { McpToolsSection } from "./coingecko-mcp/mcp-tools-section";
import { McpWhyCard } from "./coingecko-mcp/mcp-why-card";

/**
 * Public intro for the CoinGecko RWA MCP server. Marketing shell only: the same header, footer and cards as the
 * rest of the site. It does not prepare a transaction.
 */
export function CoingeckoMcpPage({ locale }: { locale: Locale }) {
  const t = getT(locale, "mcp");
  const href = (path: string) => localizedHref(path, locale);

  return (
    <InkShell>
      <SiteHeader />
      <main id="main" data-testid="mcp-page">
        <McpHero t={t} href={href} />
        <McpWhyCard t={t} />
        <McpHowSection t={t} />
        <McpToolsSection t={t} />
        <McpInstallCard t={t} href={href} />
        <McpCodeCard t={t} />
        <McpCtaCard t={t} href={href} />
      </main>
      <SiteFooter variant="marketing" locale={locale} />
    </InkShell>
  );
}

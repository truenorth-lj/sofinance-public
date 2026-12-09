import Link from "next/link";
import { CopySnippet } from "@/components/copy-snippet";
import { InkCard, InkShell } from "@/components/ink";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import type { Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { getT } from "@/i18n/server";
import {
  COINGECKO_MCP_CLAUDE,
  COINGECKO_MCP_DEMO_URL,
  COINGECKO_MCP_QUICKSTART,
  COINGECKO_MCP_REPO_URL,
  COINGECKO_MCP_TOOL_GROUPS,
  HOSTED_MCP_CODE_URL,
  type CoingeckoMcpToolGroupId,
} from "@/lib/coingecko-mcp-intro";
import { APP_ROUTES } from "@/lib/public-urls";
import { EXTERNAL_LINK_PROPS } from "@/lib/social-links";

const primaryBtn =
  "inline-flex h-12 items-center justify-center rounded-full bg-lemon px-6 text-sm font-semibold text-ink outline-none transition-colors hover:bg-[#fff27f] focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]";
const secondaryBtn =
  "inline-flex h-12 items-center justify-center rounded-full border border-white/30 px-6 text-sm font-semibold text-cream outline-none transition-colors hover:border-cream focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]";

const STEPS = [
  { title: "stepMarketTitle", body: "stepMarketBody", credit: true },
  { title: "stepPrepareTitle", body: "stepPrepareBody", credit: false },
  { title: "stepSignTitle", body: "stepSignBody", credit: false },
] as const;

/**
 * Public intro for the CoinGecko RWA MCP server. Marketing shell only: the same header, footer and cards as the
 * rest of the site. It does not prepare a transaction.
 */
export function CoingeckoMcpPage({ locale }: { locale: Locale }) {
  const t = getT(locale, "mcp");
  const href = (path: string) => localizedHref(path, locale);
  const groupLabel = (id: CoingeckoMcpToolGroupId) => {
    switch (id) {
      case "market": return t("groupMarket");
      case "wallet": return t("groupWallet");
      case "open": return t("groupOpen");
      case "add": return t("groupAdd");
      case "reduce": return t("groupReduce");
      case "verify": return t("groupVerify");
    }
  };

  return (
    <InkShell>
      <SiteHeader />
      <main id="main" data-testid="mcp-page">
        <header data-testid="mcp-hero" className="px-1 pb-2 pt-8 sm:pt-10">
          <h1 className="max-w-4xl text-[clamp(2rem,4.5vw,3.25rem)] font-medium leading-[1.05] tracking-[-0.045em] text-cream">
            {t("heroTitle")}
          </h1>
          <p className="mt-4 max-w-3xl text-sm leading-6 text-cream/80 sm:text-base sm:leading-7">
            {t("heroPitch")}
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <a href={COINGECKO_MCP_REPO_URL} {...EXTERNAL_LINK_PROPS} className={`${primaryBtn} w-full sm:w-auto`}>
              {t("viewOnGithub")}
            </a>
            <a href={COINGECKO_MCP_DEMO_URL} {...EXTERNAL_LINK_PROPS} className={`${secondaryBtn} w-full sm:w-auto`}>
              {t("watchDemo")}
            </a>
            <Link href={href("/app")} className={`${secondaryBtn} w-full sm:w-auto`}>
              {t("openApp")}
            </Link>
          </div>
        </header>

        <InkCard className="mt-6" aria-labelledby="mcp-why-title">
          <h2 id="mcp-why-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("whyTitle")}</h2>
          <p className="mt-3 text-sm leading-7 text-cream/85">{t("whyBody")}</p>
        </InkCard>

        <section aria-labelledby="mcp-how-title" data-testid="mcp-how" className="mt-3">
          <div className="px-1">
            <h2 id="mcp-how-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("howTitle")}</h2>
            <p className="mt-2 text-sm leading-6 text-smoke">{t("howLead")}</p>
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <InkCard key={step.title} aria-labelledby={`mcp-step-${index + 1}`}>
                <p className="font-data text-[11px] uppercase tracking-[0.14em] text-lemon">0{index + 1}</p>
                <h3 id={`mcp-step-${index + 1}`} className="mt-3 text-[15px] font-semibold text-cream">{t(step.title)}</h3>
                <p className="mt-2 text-sm leading-6 text-cream/85">{t(step.body)}</p>
                {step.credit ? (
                  <p className="mt-4 text-xs leading-5 text-smoke">{t("attribution")}</p>
                ) : null}
              </InkCard>
            ))}
          </div>
        </section>

        <section aria-labelledby="mcp-tools-title" data-testid="mcp-tools" className="mt-3">
          <div className="px-1">
            <h2 id="mcp-tools-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("toolsTitle")}</h2>
            <p className="mt-2 text-sm leading-6 text-smoke">{t("toolsLead")}</p>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {COINGECKO_MCP_TOOL_GROUPS.map((group) => (
              <InkCard key={group.id} aria-labelledby={`mcp-tools-${group.id}`}>
                <h3 id={`mcp-tools-${group.id}`} className="text-[15px] font-semibold text-cream">{groupLabel(group.id)}</h3>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {group.tools.map((name) => (
                    <li key={name}>
                      <code className="inline-block rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 font-data text-[11px] leading-4 text-cream/90">
                        {name}
                      </code>
                    </li>
                  ))}
                </ul>
              </InkCard>
            ))}
          </div>
        </section>

        <InkCard className="mt-3" aria-labelledby="mcp-install-title">
          <h2 id="mcp-install-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("installTitle")}</h2>
          <p className="mt-3 text-sm leading-7 text-cream/85">{t("installLead")}</p>
          <div className="mt-4">
            <CopySnippet
              title={t("installQuickstartLabel")}
              code={COINGECKO_MCP_QUICKSTART}
              copyLabel={t("copy")}
              copiedLabel={t("copied")}
            />
          </div>
          <p className="mt-4 text-sm leading-7 text-cream/85">{t("installClaudeLead")}</p>
          <div className="mt-3">
            <CopySnippet
              title={t("installClaudeLabel")}
              code={COINGECKO_MCP_CLAUDE}
              copyLabel={t("copy")}
              copiedLabel={t("copied")}
            />
          </div>
          <p className="mt-4 text-sm leading-7 text-smoke">{t("installCursorNote")}</p>
          <p className="mt-3 text-sm leading-7 text-cream/85">
            {t("installTokenBefore")}
            <Link href={href(APP_ROUTES.ai)} className="text-cream underline underline-offset-2">{t("installTokenLink")}</Link>
            {t("installTokenAfter")}
          </p>
        </InkCard>

        <InkCard className="mt-3" aria-labelledby="mcp-code-title" data-testid="mcp-code">
          <h2 id="mcp-code-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("codeTitle")}</h2>
          <p className="mt-3 text-sm leading-7 text-cream/85">{t("codeLead")}</p>
          <ul className="mt-4 space-y-3 text-sm leading-6">
            <li>
              <p className="text-cream">{t("codeRwaLabel")}</p>
              <a href={COINGECKO_MCP_REPO_URL} {...EXTERNAL_LINK_PROPS} className="mt-1 inline-block break-all text-cream underline underline-offset-2">{COINGECKO_MCP_REPO_URL}</a>
            </li>
            <li>
              <p className="text-cream">{t("codeHostedLabel")}</p>
              <a href={HOSTED_MCP_CODE_URL} {...EXTERNAL_LINK_PROPS} className="mt-1 inline-block break-all text-cream underline underline-offset-2">{HOSTED_MCP_CODE_URL}</a>
            </li>
          </ul>
        </InkCard>

        <InkCard className="mt-3" aria-labelledby="mcp-cta-title">
          <h2 id="mcp-cta-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("ctaTitle")}</h2>
          <p className="mt-3 text-sm leading-7 text-cream/85">{t("ctaBody")}</p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <a href={COINGECKO_MCP_REPO_URL} {...EXTERNAL_LINK_PROPS} className={`${primaryBtn} w-full sm:w-auto`}>
              {t("viewOnGithub")}
            </a>
            <Link href={href("/app")} className={`${secondaryBtn} w-full sm:w-auto`}>
              {t("openApp")}
            </Link>
          </div>
        </InkCard>
      </main>
      <SiteFooter variant="marketing" locale={locale} />
    </InkShell>
  );
}

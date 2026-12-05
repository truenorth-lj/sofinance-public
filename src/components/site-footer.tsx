import type { ReactNode } from "react";
import Link from "next/link";
import { XIcon } from "@/components/x-icon";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { chromeMessages } from "@/i18n/chrome";
import { localizedHref } from "@/i18n/links";
import { APP_ROUTES, BLOG_ROUTES, DOCS_ROUTES, FAQ_ROUTE, GUIDE_ROUTES, LEGAL_ROUTES, LLMS_TXT_ROUTE, MCP_ROUTE } from "@/lib/public-urls";
import { EXTERNAL_LINK_PROPS, SOCIAL_LINKS } from "@/lib/social-links";
import { GeckoTerminalAttribution } from "./gecko-terminal-attribution";

export const SITE_TAGLINE = chromeMessages(DEFAULT_LOCALE).footer.tagline;
/** Stays English on every locale: region and legal wording is translated only in the legal PR, after LJ's review. */
export const SITE_REGION_LINE = "Not available to US persons or restricted regions.";

const linkClass = "transition-colors hover:text-cream";

/**
 * One site footer. `variant` only hides Blog on app pages (11/4: Blog stays on the marketing site).
 * Tagline and the region line are the same everywhere. Labels follow `locale`; a link goes to the translated page when
 * there is one (`localizedHref`), else to the English page.
 */
export function SiteFooter({ variant = "marketing", locale = DEFAULT_LOCALE }: { variant?: "marketing" | "app"; locale?: Locale }) {
  const showBlog = variant === "marketing";
  const t = chromeMessages(locale).footer;
  const href = (path: string) => localizedHref(path, locale);
  return (
    <footer
      data-testid="site-footer"
      className="mt-10 flex flex-col gap-5 border-t border-white/10 px-1 py-6 font-data text-[11px] uppercase tracking-[0.12em] text-smoke"
    >
      <p>SoFinance · {t.tagline}</p>
      <div className="flex flex-col gap-5 sm:flex-row sm:flex-wrap sm:gap-x-12 sm:gap-y-5">
        <FooterGroup label={t.product}>
          <Link href={href(APP_ROUTES.rwaPairs)} className={linkClass}>{t.pools}</Link>
          <Link href={href(APP_ROUTES.home)} className={linkClass}>{t.portfolio}</Link>
          <Link href={href(APP_ROUTES.ai)} className={linkClass}>{t.aiAgents}</Link>
          <Link href={href(MCP_ROUTE)} className={linkClass}>{t.mcp}</Link>
        </FooterGroup>
        <FooterGroup label={t.learnGroup}>
          <Link href={href(GUIDE_ROUTES.learn)} className={linkClass}>{t.learn}</Link>
          <Link href={href(DOCS_ROUTES.home)} className={linkClass}>{t.docs}</Link>
          <Link href={href(FAQ_ROUTE)} className={linkClass}>{t.faq}</Link>
          <Link href={href(GUIDE_ROUTES.fees)} className={linkClass}>{t.pricing}</Link>
          {showBlog ? <Link href={href(BLOG_ROUTES.home)} className={linkClass}>{t.blog}</Link> : null}
        </FooterGroup>
        <FooterGroup label={t.legal}>
          <Link href={href(DOCS_ROUTES.risks)} className={linkClass}>{t.risks}</Link>
          <Link href={LEGAL_ROUTES.terms} className={linkClass}>{t.terms}</Link>
        </FooterGroup>
        <nav aria-label={t.elsewhere} className="flex flex-wrap items-center gap-5">
          <a
            href={SOCIAL_LINKS.x.href}
            {...EXTERNAL_LINK_PROPS}
            aria-label={SOCIAL_LINKS.x.ariaLabel}
            className={`inline-flex items-center gap-1.5 ${linkClass}`}
          >
            <XIcon className="h-3 w-3" />
            {SOCIAL_LINKS.x.label}
          </a>
          <a href={LLMS_TXT_ROUTE} className={linkClass} title={t.llmsTxtTitle}>
            llms.txt
          </a>
        </nav>
      </div>
      <p>{SITE_REGION_LINE}</p>
      <p>
        <GeckoTerminalAttribution locale={locale} />
      </p>
    </footer>
  );
}

function FooterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="flex flex-col gap-2">
      <p className="text-smoke/70">{label}</p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">{children}</div>
    </nav>
  );
}

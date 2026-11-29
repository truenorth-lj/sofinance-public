"use client";

import { InkShell } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { chromeMessages } from "@/i18n/chrome";
import { useLocale } from "@/i18n/locale-context";

/**
 * The 404 page body, used by `[locale]/not-found.tsx` (notFound() in a page) and `app/not-found.tsx` (unmatched URLs and
 * the proxy's missing-route rewrites, so those are English for now). A client component because not-found files get no params: the language
 * is the rendered tree's (`LocaleProvider`). No language switch: a 404 URL has no page to switch to.
 */
export function NotFoundView() {
  const locale = useLocale();
  const t = chromeMessages(locale).notFound;
  return (
    <InkShell>
      <SiteHeader hideLanguageSwitch />
      <main id="main">
        <PageHeader title={t.title} subline={t.subline} />
      </main>
      <SiteFooter variant="marketing" locale={locale} />
    </InkShell>
  );
}

import { notFound } from "next/navigation";
import { SiteRootDocument } from "@/components/site-root-document";
import { isLiveLocale, LIVE_LOCALES, LOCALE_HTML_LANG } from "@/i18n/config";

/**
 * Live locales are prerendered. No `dynamicParams = false` here: segment config is inherited, and it would turn
 * on-demand child params (the ISR `/pools/[slug]` pages) into 404s. Public requests always reach this segment through
 * the proxy's locale step, which only ever writes a live locale; anything else is a 404 below.
 */
export function generateStaticParams() {
  return LIVE_LOCALES.map((locale) => ({ locale }));
}

export default async function RootLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLiveLocale(locale)) notFound();
  return <SiteRootDocument lang={LOCALE_HTML_LANG[locale]}>{children}</SiteRootDocument>;
}

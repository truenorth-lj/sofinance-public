import { notFound } from "next/navigation";
import { SiteRootDocument } from "@/components/site-root-document";
import { isLocale } from "@/i18n/config";
import { prerenderedLocales } from "@/i18n/coverage";

/**
 * English is prerendered; another locale is prerendered once `coverage.ts` lists any of its pages. No
 * `dynamicParams = false` here: segment config is inherited, and it would turn on-demand child params (the ISR
 * `/pools/[slug]` pages) into 404s. Public requests reach this segment only through the proxy's locale step, which
 * writes a known locale and sends untranslated `/zh-hans/*` paths to a 404; anything else is a 404 below.
 */
export function generateStaticParams() {
  return prerenderedLocales().map((locale) => ({ locale }));
}

export default async function RootLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <SiteRootDocument locale={locale}>{children}</SiteRootDocument>;
}

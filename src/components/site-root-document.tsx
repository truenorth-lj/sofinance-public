import { Suspense } from "react";
import { Geist_Mono, Host_Grotesk } from "next/font/google";
import { AnalyticsRoot } from "@/components/analytics-root";
import { RegionNotice } from "@/components/region-notice";
import { LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { LocaleProvider } from "@/i18n/locale-context";

const display = Host_Grotesk({ subsets: ["latin"], variable: "--font-grotesk" });
const data = Geist_Mono({ subsets: ["latin"], variable: "--font-mono-data" });

/**
 * The `<html>`/`<body>` shell shared by the `[locale]` root layout and the top-level 404 (unmatched URLs), so fonts,
 * analytics and the region notice behave the same on both. No message provider here: server components translate with
 * `getT` (no client JS), and a client route that needs messages (`/app`, C1+) mounts `I18nProvider` with only its own
 * namespaces, so marketing pages never ship the i18n runtime.
 */
export function SiteRootDocument({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return (
    <html lang={LOCALE_HTML_LANG[locale]} className={`h-full antialiased ${display.variable} ${data.variable} font-display`}>
      <body className="min-h-full flex flex-col bg-canvas text-cream">
        <LocaleProvider locale={locale}>
          <Suspense fallback={null}>
            <AnalyticsRoot />
          </Suspense>
          <RegionNotice />
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}

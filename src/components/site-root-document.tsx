import { Suspense } from "react";
import { Geist_Mono, Host_Grotesk } from "next/font/google";
import { AnalyticsRoot } from "@/components/analytics-root";
import { RegionNotice } from "@/components/region-notice";
import { I18nProvider } from "@/i18n/client";
import { LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { messagesFor } from "@/i18n/messages";

const display = Host_Grotesk({ subsets: ["latin"], variable: "--font-grotesk" });
const data = Geist_Mono({ subsets: ["latin"], variable: "--font-mono-data" });

/**
 * The `<html>`/`<body>` shell shared by the `[locale]` root layout and the top-level 404 (unmatched URLs), so fonts,
 * analytics and the region notice behave the same on both. Client components get only the shared `common` messages
 * (header chrome such as the language switch); a route that needs more namespaces adds its own provider.
 */
export function SiteRootDocument({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return (
    <html lang={LOCALE_HTML_LANG[locale]} className={`h-full antialiased ${display.variable} ${data.variable} font-display`}>
      <body className="min-h-full flex flex-col bg-canvas text-cream">
        <I18nProvider locale={locale} messages={messagesFor(locale, ["common"])}>
          <Suspense fallback={null}>
            <AnalyticsRoot />
          </Suspense>
          <RegionNotice />
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}

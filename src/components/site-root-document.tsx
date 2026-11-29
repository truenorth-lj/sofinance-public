import { Suspense } from "react";
import { Geist_Mono, Host_Grotesk } from "next/font/google";
import { AnalyticsRoot } from "@/components/analytics-root";
import { RegionNotice } from "@/components/region-notice";

const display = Host_Grotesk({ subsets: ["latin"], variable: "--font-grotesk" });
const data = Geist_Mono({ subsets: ["latin"], variable: "--font-mono-data" });

/**
 * The `<html>`/`<body>` shell shared by the `[locale]` root layout and the top-level 404 (unmatched URLs), so fonts,
 * analytics and the region notice behave the same on both.
 */
export function SiteRootDocument({ lang, children }: { lang: string; children: React.ReactNode }) {
  return (
    <html lang={lang} className={`h-full antialiased ${display.variable} ${data.variable} font-display`}>
      <body className="min-h-full flex flex-col bg-canvas text-cream">
        <Suspense fallback={null}>
          <AnalyticsRoot />
        </Suspense>
        <RegionNotice />
        {children}
      </body>
    </html>
  );
}

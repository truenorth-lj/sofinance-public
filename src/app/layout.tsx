import type { Metadata } from "next";
import { OG_IMAGE, SITE_DEFAULT_DESCRIPTION, SITE_DEFAULT_TITLE, SITE_NAME, SITE_TITLE_TEMPLATE, SITE_X_HANDLE, siteMetadataBase } from "@/lib/seo";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteMetadataBase(),
  title: { default: SITE_DEFAULT_TITLE, template: SITE_TITLE_TEMPLATE },
  description: SITE_DEFAULT_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_US",
    title: SITE_DEFAULT_TITLE,
    description: SITE_DEFAULT_DESCRIPTION,
    images: [{ ...OG_IMAGE }],
  },
  twitter: {
    card: "summary_large_image",
    site: SITE_X_HANDLE,
    title: SITE_DEFAULT_TITLE,
    description: SITE_DEFAULT_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

/**
 * Pass-through top layout. The real root layout (`<html lang>`) is `[locale]/layout.tsx`; this one only carries the
 * site-wide metadata and styles so the top-level `not-found.tsx` (unmatched URLs) shares them.
 */
export default function TopLayout({ children }: { children: React.ReactNode }) {
  return children;
}

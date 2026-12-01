import type { ReactNode } from "react";
import { BlogShell } from "@/components/blog/blog-shell";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";

export default async function BlogLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <BlogShell locale={isLocale(locale) ? locale : DEFAULT_LOCALE}>{children}</BlogShell>;
}

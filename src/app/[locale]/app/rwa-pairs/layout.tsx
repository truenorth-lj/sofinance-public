import { paramsLocale } from "@/i18n/params";
import { poolsCopy } from "@/lib/pools-copy";
import { pageMetadata } from "@/lib/seo";
import { APP_ROUTES } from "@/lib/public-urls";

/** `/pools` (and `/zh-hans/pools`): self canonical, with hreflang once the zh list is covered. */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await paramsLocale(params);
  const { meta } = poolsCopy(locale);
  return pageMetadata({ title: meta.title, description: meta.description, path: APP_ROUTES.rwaPairs, locale });
}

export default function RwaPairsLayout({ children }: { children: React.ReactNode }) {
  return children;
}

import { notFound } from "next/navigation";
import { GuideArticle } from "@/components/guides/guide-article";
import { guideRouteMetadata, guideStaticParams, resolveGuideRoute, type GuideRouteParams } from "@/lib/guides-route";

export const dynamic = "force-static";
export const dynamicParams = false;

/** English: every use case. Chinese: only the translated ones (see `guideStaticParams`). */
export function generateStaticParams({ params }: { params: { locale: string } }) {
  return guideStaticParams("use-case", params.locale);
}

export async function generateMetadata({ params }: { params: Promise<GuideRouteParams> }) {
  return guideRouteMetadata("use-case", params);
}

export default async function UseCasePage({ params }: { params: Promise<GuideRouteParams> }) {
  const found = await resolveGuideRoute("use-case", params);
  if (!found) notFound();
  return <GuideArticle page={found.page} locale={found.locale} />;
}

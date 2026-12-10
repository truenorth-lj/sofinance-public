import { notFound } from "next/navigation";
import { GuideArticle } from "@/components/guides/guide-article";
import { guideRouteMetadata, guideStaticParams, resolveGuideRoute, type GuideRouteParams } from "@/lib/guides-route";

export const dynamic = "force-static";
export const dynamicParams = false;

/** English: every learn guide. Chinese: only the translated ones (see `guideStaticParams`). */
export function generateStaticParams({ params }: { params: { locale: string } }) {
  return guideStaticParams("learn", params.locale);
}

export async function generateMetadata({ params }: { params: Promise<GuideRouteParams> }) {
  return guideRouteMetadata("learn", params);
}

export default async function LearnGuidePage({ params }: { params: Promise<GuideRouteParams> }) {
  const found = await resolveGuideRoute("learn", params);
  if (!found) notFound();
  return <GuideArticle page={found.page} locale={found.locale} />;
}

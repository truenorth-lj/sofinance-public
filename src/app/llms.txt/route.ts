import { buildLlmsTxt } from "@/lib/llms-txt";

/**
 * Same ISR window as the sitemap so listed `/pools/<slug>` pages stay in step with `/sitemap.xml`.
 * Next only treats `export const revalidate = <number>` as the route segment config.
 */
export const revalidate = 900;

export async function GET() {
  const { loadPublicListedSnapshot } = await import("@/lib/public-pools-snapshot");
  return new Response(buildLlmsTxt(await loadPublicListedSnapshot()), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}

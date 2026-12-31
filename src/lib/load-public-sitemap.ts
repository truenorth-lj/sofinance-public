import { buildPublicSitemap, PUBLIC_COPY_UPDATED } from "@/lib/public-sitemap";
import type { HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import type { MetadataRoute } from "next";

/** Snapshot time shared by `/sitemap.xml`, `/sitemap-0.xml`, and `/sitemap-index.xml`. */
export function sitemapSnapshotTime(snapshot: HomepagePoolsSnapshot | null): string {
  const stamps = snapshot?.updated.map((row) => row.fetchedAt).filter(Boolean).sort() ?? [];
  return stamps.at(-1) ?? PUBLIC_COPY_UPDATED;
}

/** Same listed-pool snapshot as `/sitemap.xml`, `/sitemap-0.xml`, and `/llms.txt`. */
export async function loadPublicSitemapEntries(buildTime?: string): Promise<MetadataRoute.Sitemap> {
  const { loadPublicListedSnapshot } = await import("@/lib/public-pools-snapshot");
  const snapshot = await loadPublicListedSnapshot();
  return buildPublicSitemap(buildTime ?? sitemapSnapshotTime(snapshot), snapshot);
}

import { describe, expect, it, vi } from "vitest";
import type { Coverage } from "@/i18n/coverage";

const state = vi.hoisted(() => ({ zh: [] as string[] }));
vi.mock("@/i18n/coverage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/i18n/coverage")>();
  const live = (): Coverage => ({ "zh-hans": state.zh });
  return {
    ...actual,
    get COVERAGE() { return live(); },
    localesFor: (path: string, given = live()) => actual.localesFor(path, given),
    indexedLocalesFor: (path: string, given = live(), noindex = actual.NOINDEX) => actual.indexedLocalesFor(path, given, noindex),
  };
});

const { localizedAlternates, pageMetadata } = await import("./seo");
const { publicSitemapEntries, toSitemapUrls } = await import("@/lib/public-sitemap");
const { getCanonicalSiteUrl } = await import("@/lib/public-urls");

const LEARN: Coverage = { "zh-hans": ["/learn", "/"] };

describe("hreflang alternates", () => {
  it("emits only a canonical while a page has no translation (every page today)", () => {
    expect(localizedAlternates("/learn")).toEqual({ canonical: "/learn" });
    const meta = pageMetadata({ title: "Learn", description: "d", path: "/learn" });
    expect(meta.alternates).toEqual({ canonical: "/learn" });
    expect(meta.openGraph).toMatchObject({ locale: "en_US", url: "/learn" });
    expect(meta.openGraph).not.toHaveProperty("alternateLocale");
  });

  it("emits reciprocal en / zh-Hans / x-default alternates and a self canonical once the pair exists", () => {
    expect(localizedAlternates("/learn", "en", LEARN)).toEqual({
      canonical: "/learn",
      languages: { en: "/learn", "zh-Hans": "/zh-hans/learn", "x-default": "/learn" },
    });
    expect(localizedAlternates("/learn", "zh-hans", LEARN)).toEqual({
      canonical: "/zh-hans/learn",
      languages: { en: "/learn", "zh-Hans": "/zh-hans/learn", "x-default": "/learn" },
    });
    expect(localizedAlternates("/", "zh-hans", LEARN).canonical).toBe("/zh-hans");
    expect(localizedAlternates("/blog", "en", LEARN)).toEqual({ canonical: "/blog" });
  });

  it("sets zh Open Graph locale with the English alternate on a covered page", () => {
    state.zh = ["/learn"];
    try {
      const meta = pageMetadata({ title: "学习", description: "d", path: "/learn", locale: "zh-hans" });
      expect(meta.alternates?.canonical).toBe("/zh-hans/learn");
      expect(meta.openGraph).toMatchObject({ locale: "zh_CN", alternateLocale: ["en_US"], url: "/zh-hans/learn" });
      expect(pageMetadata({ title: "Learn", description: "d", path: "/learn" }).openGraph).toMatchObject({ alternateLocale: ["zh_CN"] });
    } finally {
      state.zh = [];
    }
  });
});

describe("sitemap alternates", () => {
  const entries = publicSitemapEntries("2026-11-29T00:00:00.000Z");

  it("lists no zh URL and no alternates while nothing is translated", () => {
    const urls = toSitemapUrls(entries);
    expect(urls).toHaveLength(entries.length);
    for (const url of urls) {
      expect(url.url).not.toContain("/zh-hans");
      expect(url).not.toHaveProperty("alternates");
    }
  });

  it("adds the zh URL and the same xhtml:link alternates to both members of a pair", () => {
    const base = getCanonicalSiteUrl();
    const urls = toSitemapUrls(entries, LEARN);
    expect(urls).toHaveLength(entries.length + 2);
    const languages = { en: `${base}/learn`, "zh-Hans": `${base}/zh-hans/learn`, "x-default": `${base}/learn` };
    expect(urls.find((url) => url.url === `${base}/learn`)?.alternates).toEqual({ languages });
    expect(urls.find((url) => url.url === `${base}/zh-hans/learn`)?.alternates).toEqual({ languages });
    expect(urls.find((url) => url.url === `${base}/zh-hans`)?.alternates?.languages).toMatchObject({ "zh-Hans": `${base}/zh-hans` });
    expect(urls.find((url) => url.url === `${base}/blog`)).not.toHaveProperty("alternates");
  });

  it("keeps a served but noindex zh page (NOINDEX: /pools/*) out of the sitemap and the hreflang set", () => {
    const base = getCanonicalSiteUrl();
    const pools: Coverage = { "zh-hans": ["/pools", "/pools/*"] };
    const urls = toSitemapUrls([...entries, { path: "/pools/tsla-tslax", lastModified: "2026-11-29T00:00:00.000Z", changeFrequency: "daily" }], pools);
    expect(urls.map((url) => url.url).filter((url) => url.includes("/zh-hans"))).toEqual([`${base}/zh-hans/pools`]);
    expect(urls.find((url) => url.url === `${base}/pools/tsla-tslax`)).not.toHaveProperty("alternates");
    expect(localizedAlternates("/pools/tsla-tslax", "zh-hans", pools)).toEqual({ canonical: "/zh-hans/pools/tsla-tslax" });
    expect(localizedAlternates("/pools/tsla-tslax", "en", pools)).toEqual({ canonical: "/pools/tsla-tslax" });
    expect(localizedAlternates("/pools", "zh-hans", pools)).toEqual({
      canonical: "/zh-hans/pools",
      languages: { en: "/pools", "zh-Hans": "/zh-hans/pools", "x-default": "/pools" },
    });
  });
});

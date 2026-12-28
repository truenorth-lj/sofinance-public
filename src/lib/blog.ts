import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import matter from "gray-matter";
import type { Metadata } from "next";
import { BLOG_ROUTES, blogArticlePath, CANONICAL_SITE_URL, getCanonicalSiteUrl } from "@/lib/public-urls";
import { ORGANIZATION_ID, serializeJsonLd } from "@/lib/json-ld";
import { OG_IMAGE, SITE_X_HANDLE, localizedAlternates } from "@/lib/seo";
import { DEFAULT_LOCALE, LOCALE_HTML_LANG, LOCALE_OG, type Locale } from "@/i18n/config";
import { indexedLocalesFor } from "@/i18n/coverage";
import { localizedPath } from "@/i18n/routing";
import { getT } from "@/i18n/server";
import { formatContentDate } from "@/lib/content-date";
import { conversionPoolPreviewHref, isFlagshipBlogCtaSlug } from "@/lib/flagship-same-stock-pool";

/** Publisher / author for every article. Never a person's name. */
export const BLOG_ORGANIZATION = "SoFinance";

const CONTENT_DIR = join(process.cwd(), "content/blog");
/**
 * Simplified Chinese translations (B1): a separate directory, so the English blog (index, RSS-like lists, sitemap,
 * llms.txt) never picks them up. Each file names its English source (`sourceSlug`, `sourceDateModified`).
 */
export const ZH_HANS_BLOG_DIR = join(process.cwd(), "content/zh-hans/blog");
/** Where each locale's articles live. English is the full blog; another locale has only its translated articles. */
export const BLOG_CONTENT_DIRS: Readonly<Record<Locale, string>> = { en: CONTENT_DIR, "zh-hans": ZH_HANS_BLOG_DIR };
const PUBLIC_DIR = join(process.cwd(), "public");
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export type BlogHero = {
  src: string;
  alt: string;
};

type BlogImageSize = {
  width: number;
  height: number;
};

/** Optional Q&A pairs, emitted as FAQPage JSON-LD. Each pair should also appear in the article body. */
export type BlogFaqItem = {
  question: string;
  answer: string;
};

/** Optional article CTA from frontmatter. `href` is a site path such as `/pools`. */
export type BlogCta = {
  href: string;
  label: string;
  note?: string;
};

export type BlogArticle = {
  slug: string;
  title: string;
  description: string;
  datePublished: string;
  dateModified: string;
  hero: BlogHero;
  faq: BlogFaqItem[];
  cta?: BlogCta;
  body: string;
  /** Translations only: the English article this was translated from, and that article's dateModified at the time. */
  source?: { slug: string; dateModified: string };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, label: string, file: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${file}: ${label} is required`);
  }
  return value.trim();
}

function requireDate(value: unknown, label: string, file: string): string {
  const date = requireString(value, label, file);
  if (!ISO_DATE.test(date)) {
    throw new Error(`${file}: ${label} must be YYYY-MM-DD`);
  }
  return date;
}

function parseHero(value: unknown, file: string): BlogHero {
  if (!isRecord(value)) throw new Error(`${file}: hero is required`);
  const src = requireString(value.src, "hero.src", file);
  const alt = requireString(value.alt, "hero.alt", file);
  if (!src.startsWith("/blog/")) {
    throw new Error(`${file}: hero.src must be a /blog/ public path`);
  }
  return { src, alt };
}

function parseCta(value: unknown, file: string): BlogCta | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error(`${file}: cta must be an object`);
  const href = requireString(value.href, "cta.href", file);
  const label = requireString(value.label, "cta.label", file);
  if (!href.startsWith("/") || href.startsWith("//")) {
    throw new Error(`${file}: cta.href must be a site path`);
  }
  const note = value.note === undefined ? undefined : requireString(value.note, "cta.note", file);
  return { href, label, ...(note ? { note } : {}) };
}

function parseFaq(value: unknown, file: string): BlogFaqItem[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`${file}: faq must be a list`);
  return value.map((item, index) => {
    if (!isRecord(item)) throw new Error(`${file}: faq[${index}] must have question and answer`);
    return {
      question: requireString(item.question, `faq[${index}].question`, file),
      answer: requireString(item.answer, `faq[${index}].answer`, file),
    };
  });
}

function parseArticleFile(filename: string, dir: string = CONTENT_DIR): BlogArticle {
  const slug = filename.replace(/\.(md|mdx)$/, "");
  if (!SLUG.test(slug)) {
    throw new Error(`${filename}: slug must be lowercase kebab-case`);
  }

  const raw = readFileSync(join(dir, filename), "utf8");
  const { data, content } = matter(raw);

  if (!isRecord(data)) throw new Error(`${filename}: frontmatter is required`);
  if ("author" in data) {
    throw new Error(`${filename}: do not set author; articles are published by ${BLOG_ORGANIZATION}`);
  }

  const title = requireString(data.title, "title", filename);
  const description = requireString(data.description, "description", filename);
  const datePublished = requireDate(data.datePublished, "datePublished", filename);
  const dateModified = requireDate(data.dateModified ?? data.datePublished, "dateModified", filename);
  const hero = parseHero(data.hero, filename);
  const faq = parseFaq(data.faq, filename);
  const parsedCta = parseCta(data.cta, filename);
  const cta = parsedCta && isFlagshipBlogCtaSlug(slug)
    ? { ...parsedCta, href: conversionPoolPreviewHref() }
    : parsedCta;
  const source = data.sourceSlug === undefined
    ? undefined
    : { slug: requireString(data.sourceSlug, "sourceSlug", filename), dateModified: requireDate(data.sourceDateModified, "sourceDateModified", filename) };

  return {
    slug,
    title,
    description,
    datePublished,
    dateModified,
    hero,
    faq,
    body: content.trim(),
    ...(cta ? { cta } : {}),
    ...(source ? { source } : {}),
  };
}

function listBlogFilenames(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md") || name.endsWith(".mdx"))
    .sort();
}

/** Articles in `dir` (default: the English blog), newest first. */
export function listBlogArticles(dir: string = CONTENT_DIR): BlogArticle[] {
  return listBlogFilenames(dir)
    .map((filename) => parseArticleFile(filename, dir))
    .sort((a, b) => {
      const byDate = b.datePublished.localeCompare(a.datePublished);
      return byDate !== 0 ? byDate : a.slug.localeCompare(b.slug);
    });
}

export function getBlogArticle(slug: string, locale: Locale = DEFAULT_LOCALE): BlogArticle | null {
  return listBlogArticles(BLOG_CONTENT_DIRS[locale]).find((article) => article.slug === slug) ?? null;
}

/** HTML time attributes are lowercase; React's dateTime prop can leak through RSC. */
export function blogTimeProps(isoDate: string): { datetime: string } {
  return { datetime: isoDate };
}

/** An article date as shown in `locale`: "November 21, 2026" in English, 2026年11月21日 in Chinese. */
export function formatBlogDate(isoDate: string, locale: Locale = DEFAULT_LOCALE): string {
  return formatContentDate(isoDate, locale, formatEnglishBlogDate);
}

function formatEnglishBlogDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const monthName = MONTHS[(month ?? 0) - 1];
  if (!year || !monthName || !day) {
    throw new Error(`Invalid blog date: ${isoDate}`);
  }
  return `${monthName} ${day}, ${year}`;
}

function absoluteUrl(path: string, base = getCanonicalSiteUrl()): string {
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return path === "/" ? base : `${base}${path}`;
}

/** Sync PNG size from the on-disk file so next/image can reserve layout. */
export function getPublicPngSize(src: string): BlogImageSize {
  if (!src.startsWith("/")) {
    throw new Error(`Image src must be a root-relative public path: ${src}`);
  }
  const file = join(PUBLIC_DIR, src.slice(1));
  const buf = readFileSync(file);
  if (buf.length < 24 || buf.subarray(1, 4).toString("ascii") !== "PNG") {
    throw new Error(`Not a PNG: ${src}`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export function articleCanonicalPath(slug: string): string {
  return blogArticlePath(slug);
}

/** Canonical (self, per locale) plus hreflang alternates once the article has a translated pair (`coverage.ts`). */
export function blogArticleMetadata(article: BlogArticle, locale: Locale = DEFAULT_LOCALE): Metadata {
  const path = articleCanonicalPath(article.slug);
  const canonical = absoluteUrl(localizedPath(path, locale));
  const { languages } = localizedAlternates(path, locale);
  const alternateLocale = indexedLocalesFor(path).filter((each) => each !== locale).map((each) => LOCALE_OG[each]);
  const image = absoluteUrl(article.hero.src);
  const size = getPublicPngSize(article.hero.src);

  return {
    title: article.title,
    description: article.description,
    alternates: { canonical, ...(languages ? { languages } : {}) },
    openGraph: {
      type: "article",
      title: article.title,
      description: article.description,
      url: canonical,
      siteName: BLOG_ORGANIZATION,
      locale: LOCALE_OG[locale],
      ...(alternateLocale.length ? { alternateLocale } : {}),
      images: [
        {
          url: image,
          alt: article.hero.alt,
          width: size.width,
          height: size.height,
        },
      ],
      publishedTime: article.datePublished,
      modifiedTime: article.dateModified,
      authors: [BLOG_ORGANIZATION],
    },
    twitter: {
      card: "summary_large_image",
      site: SITE_X_HANDLE,
      title: article.title,
      description: article.description,
      images: [image],
    },
  };
}

/** Blog index: self canonical per locale, hreflang once the index has a translated pair (`coverage.ts`). */
export function blogIndexMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getT(locale, "guides");
  const canonical = absoluteUrl(localizedPath(BLOG_ROUTES.home, locale));
  const { languages } = localizedAlternates(BLOG_ROUTES.home, locale);
  const alternateLocale = indexedLocalesFor(BLOG_ROUTES.home).filter((each) => each !== locale).map((each) => LOCALE_OG[each]);
  const title = t("blogIndexMetaTitle");
  const description = t("blogIndexMetaDescription");
  return {
    title,
    description,
    alternates: { canonical, ...(languages ? { languages } : {}) },
    openGraph: {
      type: "website",
      title: `${title} · SoFinance`,
      description,
      url: canonical,
      siteName: BLOG_ORGANIZATION,
      locale: LOCALE_OG[locale],
      ...(alternateLocale.length ? { alternateLocale } : {}),
      images: [{ ...OG_IMAGE }],
    },
    twitter: {
      card: "summary_large_image",
      site: SITE_X_HANDLE,
      images: [OG_IMAGE.url],
      title: `${title} · SoFinance`,
      description,
    },
  };
}

type JsonLd = Record<string, unknown>;

export function blogArticleJsonLd(article: BlogArticle, locale: Locale = DEFAULT_LOCALE): JsonLd {
  const t = getT(locale, "guides");
  const canonical = absoluteUrl(localizedPath(articleCanonicalPath(article.slug), locale));
  const image = absoluteUrl(article.hero.src);
  const organization = {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: BLOG_ORGANIZATION,
    url: CANONICAL_SITE_URL,
  };

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: article.title,
        description: article.description,
        image,
        datePublished: article.datePublished,
        dateModified: article.dateModified,
        ...(locale === DEFAULT_LOCALE ? {} : { inLanguage: LOCALE_HTML_LANG[locale] }),
        author: organization,
        publisher: organization,
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": canonical,
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: t("breadcrumbHome"), item: CANONICAL_SITE_URL },
          { "@type": "ListItem", position: 2, name: t("breadcrumbBlog"), item: absoluteUrl(BLOG_ROUTES.home) },
          { "@type": "ListItem", position: 3, name: article.title, item: canonical },
        ],
      },
      ...(article.faq.length > 0
        ? [
            {
              "@type": "FAQPage",
              "@id": `${canonical}#faq`,
              mainEntity: article.faq.map((item) => ({
                "@type": "Question",
                name: item.question,
                acceptedAnswer: { "@type": "Answer", text: item.answer },
              })),
            },
          ]
        : []),
    ],
  };
}

export function blogIndexJsonLd(articles: BlogArticle[], locale: Locale = DEFAULT_LOCALE): JsonLd {
  const t = getT(locale, "guides");
  return {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: t("blogName"),
    url: absoluteUrl(localizedPath(BLOG_ROUTES.home, locale)),
    ...(locale === DEFAULT_LOCALE ? {} : { inLanguage: LOCALE_HTML_LANG[locale] }),
    publisher: {
      "@type": "Organization",
      "@id": ORGANIZATION_ID,
      name: BLOG_ORGANIZATION,
      url: CANONICAL_SITE_URL,
    },
    blogPost: articles.map((article) => ({
      "@type": "BlogPosting",
      headline: article.title,
      description: article.description,
      datePublished: article.datePublished,
      url: absoluteUrl(localizedPath(articleCanonicalPath(article.slug), locale)),
    })),
  };
}

export { serializeJsonLd };

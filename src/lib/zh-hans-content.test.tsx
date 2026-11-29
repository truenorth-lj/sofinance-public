import { readFileSync } from "node:fs";
import { join } from "node:path";
import matter from "gray-matter";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/zh-hans/learn" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(), notFound: () => { throw new Error("notFound"); } }));

import { COVERAGE, isCovered } from "@/i18n/coverage";
import { chineseCopyViolations } from "@/i18n/lint/copy-rules";
import { LocaleProvider } from "@/i18n/locale-context";
import { chromeMessages } from "@/i18n/chrome";
import { getT } from "@/i18n/server";
import { BLOG_CONTENT_DIRS, getBlogArticle, listBlogArticles, ZH_HANS_BLOG_DIR, blogArticleJsonLd, blogArticleMetadata, articleCanonicalPath } from "@/lib/blog";
import { GUIDE_RISK_LINE, guideAnswerText, guideBySlug, type GuidePage } from "@/lib/guides";
import { ZH_HANS_GUIDES, ZH_HANS_LEARN_INDEX, zhHansGuideSource } from "@/lib/guides-zh-hans";
import { DOCS_PAGES } from "@/lib/docs-nav";
import { ZH_HANS_DOCS_PAGES } from "@/lib/docs-nav-zh-hans";
import { buildLlmsTxt } from "@/lib/llms-txt";
import { DOCS_ROUTES, getCanonicalSiteUrl } from "@/lib/public-urls";
import { NotFoundView } from "@/components/not-found-view";
import LearnGuidePage, { generateMetadata as guideMetadata, generateStaticParams as guideParams } from "@/app/[locale]/learn/[slug]/page";
import LearnIndexPage, { generateMetadata as indexMetadata } from "@/app/[locale]/learn/page";
import { generateStaticParams as blogParams } from "@/app/[locale]/blog/[slug]/page";

/**
 * B1 parity and copy checks for every Simplified Chinese page (sofi-specs/zh-hans-core-tutorials.md §6): the zh copy
 * follows its English source (dates, question ids, list shapes, every number), passes the copy rules, links only to
 * pages that exist in zh (or to English pages marked （英文）), and coverage.ts lists exactly the translated pages.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Numbers in prose, as a sorted multiset. Link targets are ignored; dates count as one token in either language. */
function numbers(text: string): string[] {
  const dates: string[] = [];
  const pad = (value: string | number) => String(value).padStart(2, "0");
  const month = (name: string) => pad(MONTHS.findIndex((each) => each.startsWith(name.slice(0, 3))) + 1);
  const MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
  const prose = text
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/https?:\/\/\S+/g, "")
    .replace(new RegExp(`(\\d{1,2}) ${MONTH} (\\d{4})`, "g"), (_, day, name, year) => {
      dates.push(`${year}-${month(name)}-${pad(day)}`);
      return "";
    })
    .replace(new RegExp(`${MONTH} (\\d{1,2}), (\\d{4})`, "g"), (_, name, day, year) => {
      dates.push(`${year}-${month(name)}-${pad(day)}`);
      return "";
    })
    .replace(new RegExp(`${MONTH} (\\d{4})`, "g"), (_, name, year) => {
      dates.push(`${year}-${month(name)}`);
      return "";
    })
    .replace(/(\d{4})年(\d{1,2})月(\d{1,2})日/g, (_, year, m, day) => {
      dates.push(`${year}-${pad(m)}-${pad(day)}`);
      return "";
    })
    .replace(/(\d{4})年(\d{1,2})月/g, (_, year, m) => {
      dates.push(`${year}-${pad(m)}`);
      return "";
    });
  return [...(prose.match(/±?\d+(?:\.\d+)?%?/g) ?? []), ...dates].sort();
}

const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;

function guideText(page: GuidePage): string[] {
  return [page.label, page.metaTitle, page.metaDescription, page.heroLabel, page.title, page.intro,
    ...page.qas.flatMap((qa) => [qa.question, guideAnswerText(qa)]), ...page.related.map((link) => link.label)];
}

const zhBlog = listBlogArticles(ZH_HANS_BLOG_DIR);
const ZH_HANS_DOCS_PATHS = DOCS_PAGES.filter((page) => ZH_HANS_DOCS_PAGES[page.slug]).map((page) => page.href);

/** Server render inside the zh document's locale context (what the [locale] layout provides). */
const renderZh = (node: ReactNode) => renderToStaticMarkup(<LocaleProvider locale="zh-hans">{node}</LocaleProvider>);

describe("zh-hans coverage", () => {
  it("lists exactly the translated pages: the /learn and /blog indexes, every zh guide and blog article, the FAQ and the docs except fees", () => {
    const content = ["/learn", "/blog", "/faq", ...ZH_HANS_DOCS_PATHS, ...ZH_HANS_GUIDES.map((page) => page.path), ...zhBlog.map((article) => articleCanonicalPath(article.slug))];
    expect([...COVERAGE["zh-hans"]].sort()).toEqual(content.sort());
  });

  it("prerenders only the translated slugs under /zh-hans", () => {
    expect(guideParams({ params: { locale: "zh-hans" } }).map((each) => each.slug)).toEqual(ZH_HANS_GUIDES.map((page) => page.slug));
    expect(blogParams({ params: { locale: "zh-hans" } }).map((each) => each.slug).sort()).toEqual(zhBlog.map((article) => article.slug).sort());
    expect(blogParams({ params: { locale: "en" } }).length).toBe(listBlogArticles().length);
  });
});

describe.each(ZH_HANS_GUIDES.map((page) => [page.slug, page] as const))("zh guide %s", (_slug, page) => {
  const source = zhHansGuideSource(page)!;

  it("tracks its English source: same slug, path, kind, date and question ids in order", () => {
    expect(source).toBeDefined();
    expect(page.sourceSlug).toBe(page.slug);
    expect(page.path).toBe(source.path);
    expect(page.kind).toBe(source.kind);
    expect(page.sourceUpdated, "English page changed since this translation").toBe(source.updated);
    expect(page.updated).toBe(source.updated);
    expect(page.qas.map((qa) => qa.id)).toEqual(source.qas.map((qa) => qa.id));
  });

  it("translates every paragraph and list item, with the same numbers and disclaimers per question", () => {
    page.qas.forEach((qa, index) => {
      const english = source.qas[index]!;
      expect(qa.blocks.map((block) => block.kind === "p" ? "p" : `${block.kind}:${block.items.length}`), qa.id)
        .toEqual(english.blocks.map((block) => block.kind === "p" ? "p" : `${block.kind}:${block.items.length}`));
      const zh = guideAnswerText(qa);
      const en = guideAnswerText(english);
      expect(numbers(`${qa.question} ${zh}`), qa.id).toEqual(numbers(`${english.question} ${en}`));
      expect(count(zh, /手续费不保证/g), `${qa.id}: Fees not guaranteed`).toBe(count(en, /Fees not guaranteed/g));
      expect(count(zh, /非价格预测/g), `${qa.id}: Not a prediction`).toBe(count(en, /not a prediction/gi));
      expect(zh, qa.id).not.toMatch(/[A-Za-z]{3,} [a-z]{3,} [a-z]{3,}/); // no untranslated English sentence left
    });
    expect(numbers(page.intro)).toEqual(numbers(source.intro));
  });

  it("follows the copy rules, with a unique title and a description of at most 80 characters", () => {
    for (const text of guideText(page)) expect(chineseCopyViolations(text), text).toEqual([]);
    expect([...page.metaDescription].length).toBeLessThanOrEqual(80);
    const others = ZH_HANS_GUIDES.filter((other) => other !== page);
    expect(others.map((other) => other.metaTitle)).not.toContain(page.metaTitle);
    expect(others.map((other) => other.metaDescription)).not.toContain(page.metaDescription);
  });

  it("links only to zh pages", () => {
    for (const link of page.related) {
      expect(link.label).not.toContain("（英文）");
      expect(isCovered("zh-hans", link.href), link.href).toBe(true);
      expect(link.href).not.toMatch(/^\/app/);
    }
  });

  it("renders in Chinese: zh links, JSON-LD in zh-Hans matching the visible text, zh header and footer", async () => {
    nav.pathname = `/zh-hans${page.path}`;
    const html = renderZh(await LearnGuidePage({ params: Promise.resolve({ locale: "zh-hans", slug: page.slug }) }));
    const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!.replace(/\\u003c/g, "<"));
    const [article, faq, breadcrumbs] = jsonLd["@graph"];
    expect(article.inLanguage).toBe("zh-Hans");
    expect(article.url).toBe(`https://sofinancelab.xyz/zh-hans${page.path}`);
    expect(article.dateModified).toBe(source.updated);
    expect(faq.mainEntity.map((entry: { name: string }) => entry.name)).toEqual(page.qas.map((qa) => qa.question));
    for (const qa of page.qas) for (const block of qa.blocks) for (const text of block.kind === "p" ? [block.text] : block.items) expect(html).toContain(text);
    expect(breadcrumbs.itemListElement.map((item: { name: string }) => item.name)).toEqual(["首页", "教程", page.title]);
    expect(breadcrumbs.itemListElement[1].item).toBe("https://sofinancelab.xyz/zh-hans/learn");
    expect(html).toContain(getT("zh-hans", "guides")("riskLine"));
    expect(html).toContain(`href="/zh-hans${DOCS_ROUTES.risks}"`);
    expect(html).not.toContain("风险说明（英文）");
    expect(html).toContain("更新于 2026年11月14日");
    expect(html).toContain(`SoFinance · ${chromeMessages("zh-hans").footer.tagline}`);
    expect(html).toContain('href="/zh-hans/learn"'); // header Learn pill and footer Learn link
    expect(html).toContain('href="/pools"'); // untranslated pages stay English
    expect(html).toContain("Not available to US persons or restricted regions."); // region line is legal-PR scope
    expect(html).toMatch(/<a[^>]*href="\/learn\/[^"]+"[^>]*hrefLang="en"/i); // the switch goes to the English pair
    for (const [, path] of html.matchAll(/href="\/zh-hans(\/[^"#?]*)/g)) expect(isCovered("zh-hans", path!), path).toBe(true);
  });

  it("has a self canonical and hreflang for both languages, on the zh page and its English pair", async () => {
    const zh = await guideMetadata({ params: Promise.resolve({ locale: "zh-hans", slug: page.slug }) });
    expect(zh.alternates).toEqual({ canonical: `/zh-hans${page.path}`, languages: { en: page.path, "zh-Hans": `/zh-hans${page.path}`, "x-default": page.path } });
    expect(zh.openGraph).toMatchObject({ locale: "zh_CN", alternateLocale: ["en_US"], title: `${page.metaTitle} · SoFinance` });
    const en = await guideMetadata({ params: Promise.resolve({ locale: "en", slug: page.slug }) });
    expect(en.alternates).toEqual({ ...zh.alternates, canonical: page.path });
    expect(en.title).toBe(source.metaTitle);
  });
});

describe("zh /learn index", () => {
  it("lists the zh guides at their zh URLs and the English-only guides marked （英文）", async () => {
    nav.pathname = "/zh-hans/learn";
    const html = renderZh(await LearnIndexPage({ params: Promise.resolve({ locale: "zh-hans" }) }));
    for (const page of ZH_HANS_GUIDES) expect(html).toContain(`href="/zh-hans${page.path}"`);
    for (const link of ZH_HANS_LEARN_INDEX.englishLinks) {
      expect(html).toContain(`href="${link.href}"`);
      expect(link.label).toMatch(/（英文）$/);
    }
    expect(html).toContain(ZH_HANS_LEARN_INDEX.title);
    const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!.replace(/\\u003c/g, "<"));
    expect(jsonLd["@graph"][0].inLanguage).toBe("zh-Hans");
    expect(jsonLd["@graph"][0].mainEntity.itemListElement.map((item: { item: string }) => item.item)).toEqual(ZH_HANS_GUIDES.map((page) => `https://sofinancelab.xyz/zh-hans${page.path}`));
    for (const text of [ZH_HANS_LEARN_INDEX.metaTitle, ZH_HANS_LEARN_INDEX.metaDescription, ZH_HANS_LEARN_INDEX.title, ZH_HANS_LEARN_INDEX.subline, ZH_HANS_LEARN_INDEX.learnGroup, ZH_HANS_LEARN_INDEX.englishGroup]) {
      expect(chineseCopyViolations(text), text).toEqual([]);
    }
    expect([...ZH_HANS_LEARN_INDEX.metaDescription].length).toBeLessThanOrEqual(80);
    const metadata = await indexMetadata({ params: Promise.resolve({ locale: "zh-hans" }) });
    expect(metadata.alternates).toEqual({ canonical: "/zh-hans/learn", languages: { en: "/learn", "zh-Hans": "/zh-hans/learn", "x-default": "/learn" } });
  });
});

describe.each(zhBlog.map((article) => [article.slug] as const))("zh blog: %s", (slug) => {
  const zh = getBlogArticle(slug, "zh-hans")!;
  const en = getBlogArticle(slug)!;
  const sections = (body: string) => body.split(/^## /m);
  const raw = readFileSync(join(BLOG_CONTENT_DIRS["zh-hans"], `${slug}.md`), "utf8");
  const sourcesAt = zh.body.indexOf("## 资料来源");
  const prose = sourcesAt >= 0 ? zh.body.slice(0, sourcesAt) : zh.body;

  it("tracks its English source: dates, hero image, heading, list, table, image and FAQ counts", () => {
    expect(zh.source).toEqual({ slug: en.slug, dateModified: en.dateModified });
    expect([zh.datePublished, zh.dateModified]).toEqual([en.datePublished, en.dateModified]);
    expect(zh.hero.src).toBe(en.hero.src);
    expect(zh.hero.alt).not.toBe(en.hero.alt);
    for (const pattern of [/^## /gm, /^### /gm, /^- /gm, /^\d+\. /gm, /^\|/gm, /^!\[/gm, /^> /gm]) {
      expect(count(zh.body, pattern), String(pattern)).toBe(count(en.body, pattern));
    }
    expect([...zh.body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1])).toEqual([...en.body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]));
    expect(zh.faq.length).toBe(en.faq.length);
  });

  it("has the same numbers and disclaimers in every section", () => {
    const zhSections = sections(zh.body);
    expect(zhSections.length).toBe(sections(en.body).length);
    sections(en.body).forEach((section, index) => {
      const own = zhSections[index]!;
      expect(numbers(own), section.slice(0, 40)).toEqual(numbers(section));
      expect(count(own, /手续费不保证/g), section.slice(0, 40)).toBe(count(section, /Fees not guaranteed/g));
      expect(count(own, /非价格预测/g), section.slice(0, 40)).toBe(count(section, /Not a prediction/g));
    });
    zh.faq.forEach((item, index) => expect(numbers(`${item.question} ${item.answer}`)).toEqual(numbers(`${en.faq[index]!.question} ${en.faq[index]!.answer}`)));
    expect(numbers(zh.title)).toEqual(numbers(en.title));
  });

  it("repeats each FAQ answer verbatim in the body (FAQPage JSON-LD = visible text)", () => {
    for (const item of zh.faq) expect(zh.body).toContain(`### ${item.question}\n\n${item.answer}`);
    const jsonLd = blogArticleJsonLd(zh, "zh-hans") as { "@graph": { "@type": string; inLanguage?: string; mainEntity?: { name: string }[]; itemListElement?: { name: string }[] }[] };
    expect(jsonLd["@graph"][0]!.inLanguage).toBe("zh-Hans");
    expect(jsonLd["@graph"][1]!.itemListElement!.map((item) => item.name)).toEqual(["首页", "博客", zh.title]);
    if (zh.faq.length) expect(jsonLd["@graph"][2]!.mainEntity!.map((entry) => entry.name)).toEqual(zh.faq.map((item) => item.question));
  });

  it("follows the copy rules, renders every bold span, and marks every link to an English page （英文）", () => {
    const { data } = matter(raw);
    for (const text of [zh.title, zh.description, zh.hero.alt, zh.body, ...zh.faq.flatMap((item) => [item.question, item.answer]), String(data.title)]) {
      expect(chineseCopyViolations(text), text.slice(0, 60)).toEqual([]);
    }
    expect([...zh.description].length).toBeLessThanOrEqual(80);
    // CommonMark: ** next to CJK punctuation does not open or close bold; the rendered text must have no stray **.
    const rendered = renderToStaticMarkup(<ReactMarkdown remarkPlugins={[remarkGfm]}>{zh.body}</ReactMarkdown>).replace(/<[^>]+>/g, "");
    expect(rendered.match(/.{0,20}\*\*.{0,20}/g) ?? []).toEqual([]);
    for (const [, label, href] of zh.body.matchAll(/(?<!!)\[([^\]]+)\]\((\/[^)]*)\)/g)) {
      if (href!.startsWith("/zh-hans/")) expect(isCovered("zh-hans", href!.slice("/zh-hans".length).split("#")[0]!), href).toBe(true);
      else {
        expect(label, href).toMatch(/（英文）$/);
        expect(isCovered("zh-hans", href!.split("#")[0]!), `${href} has a zh page: link it`).toBe(false);
      }
    }
    // Links to the English site by absolute URL are marked too (the zh page exists or the label says English).
    for (const [, label, href] of prose.matchAll(/(?<!!)\[([^\]]+)\]\(https:\/\/sofinancelab\.xyz(\/[^)]*)?\)/g)) {
      if (href && href !== "/") expect(label, href).toMatch(/（英文）$/);
    }
    if (sourcesAt >= 0) expect(zh.body.slice(sourcesAt)).toMatch(/均为英文/);
  });

  it("has zh metadata with hreflang to the English article, and the English article gets the same alternates", () => {
    const path = `/blog/${slug}`;
    const zhMeta = blogArticleMetadata(zh, "zh-hans");
    expect(zhMeta.alternates).toEqual({ canonical: `${getCanonicalSiteUrl()}/zh-hans${path}`, languages: { en: path, "zh-Hans": `/zh-hans${path}`, "x-default": path } });
    expect(zhMeta.openGraph).toMatchObject({ locale: "zh_CN", alternateLocale: ["en_US"] });
    const enMeta = blogArticleMetadata(en);
    expect(enMeta.alternates).toEqual({ ...zhMeta.alternates, canonical: `${getCanonicalSiteUrl()}${path}` });
    expect(enMeta.openGraph).toMatchObject({ locale: "en_US", alternateLocale: ["zh_CN"] });
  });

  it("stays out of the English blog list", () => {
    expect(listBlogArticles().filter((article) => article.source)).toEqual([]);
    expect(listBlogArticles().map((article) => article.title)).not.toContain(zh.title);
  });
});

describe("zh chrome", () => {
  it("renders the zh 404 without a language switch", () => {
    nav.pathname = "/zh-hans/_flag-off-not-found";
    const html = renderZh(createElement(NotFoundView));
    expect(html).toContain(chromeMessages("zh-hans").notFound.title);
    expect(html).toContain(chromeMessages("zh-hans").header.skipToContent);
    expect(html).not.toContain('data-testid="language-switch"');
  });

  it("keeps the English risk line and catalog in step", () => {
    expect(getT("en", "guides")("riskLine")).toBe(GUIDE_RISK_LINE);
    expect(guideBySlug("learn", "what-is-a-same-stock-lp-pool")).toBeDefined();
  });

  it("appends the zh pages to llms.txt", () => {
    const text = buildLlmsTxt();
    const section = text.slice(text.indexOf("## Simplified Chinese pages (简体中文页面)"));
    expect(section.length).toBeGreaterThan(40);
    for (const path of COVERAGE["zh-hans"]) expect(section).toContain(`(https://sofinancelab.xyz/zh-hans${path})`);
    expect(text.slice(0, text.indexOf("## Simplified Chinese pages"))).not.toContain("/zh-hans");
  });
});

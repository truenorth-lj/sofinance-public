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
import { ZH_HANS_GUIDES, ZH_HANS_LEARN_INDEX, zhHansGuideSource, zhHansGuidesOfKind } from "@/lib/guides-zh-hans";
import { DOCS_PAGES } from "@/lib/docs-nav";
import { ZH_HANS_DOCS_PAGES } from "@/lib/docs-nav-zh-hans";
import { buildLlmsTxt } from "@/lib/llms-txt";
import { FAQ_POOLS_AS_OF, FAQ_SECTIONS } from "@/lib/faq";
import { ZH_HANS_FAQ_PAGE, ZH_HANS_FAQ_SECTIONS, ZH_HANS_FAQ_SOURCE_AS_OF } from "@/lib/faq-zh-hans";
import { docsNav, guidesNav, ZH_HANS_GUIDE_LABELS } from "@/lib/docs-nav-zh-hans";
import { docsPageMetadata } from "@/lib/seo";
import FaqPage, { generateMetadata as faqMetadata } from "@/app/[locale]/faq/page";
import BlogIndexPage, { generateMetadata as blogIndexMeta } from "@/app/[locale]/blog/page";
import DocsIndexPage from "@/app/[locale]/docs/page";
import DocsFeeAprPage from "@/app/[locale]/docs/fee-apr/page";
import DocsRisksPage from "@/app/[locale]/docs/risks/page";
import DocsWithdrawPage from "@/app/[locale]/docs/withdraw/page";
import DocsSecurityPage from "@/app/[locale]/docs/security/page";
import { DOCS_ROUTES, getCanonicalSiteUrl } from "@/lib/public-urls";
import { NotFoundView } from "@/components/not-found-view";
import LearnGuidePage, { generateMetadata as guideMetadata, generateStaticParams as guideParams } from "@/app/[locale]/learn/[slug]/page";
import UseCasePage, { generateMetadata as useCaseMetadata, generateStaticParams as useCaseParams } from "@/app/[locale]/use-cases/[slug]/page";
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
  it("lists exactly the translated pages: the homepage, the /learn and /blog indexes, every zh guide and blog article, the FAQ, the docs except fees, and the pools list and pool pages", () => {
    const content = ["/", "/learn", "/blog", "/faq", "/mcp", "/pools", "/pools/*", ...ZH_HANS_DOCS_PATHS, ...ZH_HANS_GUIDES.map((page) => page.path), ...zhBlog.map((article) => articleCanonicalPath(article.slug))];
    expect([...COVERAGE["zh-hans"]].sort()).toEqual(content.sort());
  });

  it("prerenders only the translated slugs under /zh-hans", () => {
    expect(guideParams({ params: { locale: "zh-hans" } }).map((each) => each.slug)).toEqual(zhHansGuidesOfKind("learn").map((page) => page.slug));
    expect(useCaseParams({ params: { locale: "zh-hans" } }).map((each) => each.slug)).toEqual(zhHansGuidesOfKind("use-case").map((page) => page.slug));
    expect(zhHansGuidesOfKind("learn").length + zhHansGuidesOfKind("use-case").length).toBe(ZH_HANS_GUIDES.length);
    expect(blogParams({ params: { locale: "zh-hans" } }).map((each) => each.slug).sort()).toEqual(zhBlog.map((article) => article.slug).sort());
    expect(blogParams({ params: { locale: "en" } }).length).toBe(listBlogArticles().length);
  });
});

describe.each(ZH_HANS_GUIDES.map((page) => [page.slug, page] as const))("zh guide %s", (_slug, page) => {
  const source = zhHansGuideSource(page)!;
  const GuideRoute = page.kind === "use-case" ? UseCasePage : LearnGuidePage;
  const routeMetadata = page.kind === "use-case" ? useCaseMetadata : guideMetadata;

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
      expect(count(zh, /不是预测/g), `${qa.id}: Not a prediction`).toBe(count(en, /not a prediction/gi));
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
    const html = renderZh(await GuideRoute({ params: Promise.resolve({ locale: "zh-hans", slug: page.slug }) }));
    const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!.replace(/\\u003c/g, "<"));
    const [article, faq, breadcrumbs] = jsonLd["@graph"];
    expect(article.inLanguage).toBe("zh-Hans");
    expect(article.url).toBe(`https://sofinancelab.xyz/zh-hans${page.path}`);
    expect(article.dateModified).toBe(source.updated);
    expect(faq.mainEntity.map((entry: { name: string }) => entry.name)).toEqual(page.qas.map((qa) => qa.question));
    const visible = html.replace(/<!-- -->/g, "").replace(/<a [^>]*>([^<]*)<\/a>/g, "$1");
    for (const qa of page.qas) for (const block of qa.blocks) for (const text of block.kind === "p" ? [block.text] : block.items) expect(visible).toContain(text);
    for (const qa of page.qas) for (const block of qa.blocks) if (block.kind === "p" && block.link) {
      expect(block.text, qa.id).toContain(block.link.label);
      expect(isCovered("zh-hans", block.link.href), block.link.href).toBe(true);
      expect(html).toContain(`href="/zh-hans${block.link.href}">${block.link.label}</a>`);
    }
    if (page.slug === "what-is-a-same-stock-lp-pool") expect(html).toContain('href="/zh-hans/pools">流动性池页面</a>'); // PM nit: was plain text
    expect(breadcrumbs.itemListElement.map((item: { name: string }) => item.name)).toEqual(["首页", "教程", page.title]);
    expect(breadcrumbs.itemListElement[1].item).toBe("https://sofinancelab.xyz/zh-hans/learn");
    expect(html).toContain(getT("zh-hans", "guides")("riskLine"));
    expect(html).toContain(`href="/zh-hans${DOCS_ROUTES.risks}"`);
    expect(html).not.toContain("风险说明（英文）");
    expect(html).toContain(`更新于 ${page.updated.slice(0, 4)}年${Number(page.updated.slice(5, 7))}月${Number(page.updated.slice(8, 10))}日`);
    expect(html).toContain(`SoFinance · ${chromeMessages("zh-hans").footer.tagline}`);
    expect(html).toContain('href="/zh-hans/learn"'); // header Learn pill and footer Learn link
    expect(html).toContain('href="/zh-hans/pools"'); // header Pools pill (B3)
    expect(html).toContain('href="/terms"'); // untranslated pages stay English
    expect(html).toContain("Not available to US persons or restricted regions."); // region line is legal-PR scope
    expect(html).toMatch(new RegExp(`<a[^>]*href="${page.path}"[^>]*hrefLang="en"`, "i")); // the switch goes to the English pair
    for (const [, path] of html.matchAll(/href="\/zh-hans(\/[^"#?]*)/g)) expect(isCovered("zh-hans", path!), path).toBe(true);
  });

  it("has a self canonical and hreflang for both languages, on the zh page and its English pair", async () => {
    const zh = await routeMetadata({ params: Promise.resolve({ locale: "zh-hans", slug: page.slug }) });
    expect(zh.alternates).toEqual({ canonical: `/zh-hans${page.path}`, languages: { en: page.path, "zh-Hans": `/zh-hans${page.path}`, "x-default": page.path } });
    expect(zh.openGraph).toMatchObject({ locale: "zh_CN", alternateLocale: ["en_US"], title: `${page.metaTitle} · SoFinance` });
    const en = await routeMetadata({ params: Promise.resolve({ locale: "en", slug: page.slug }) });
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
    for (const text of [ZH_HANS_LEARN_INDEX.metaTitle, ZH_HANS_LEARN_INDEX.metaDescription, ZH_HANS_LEARN_INDEX.title, ZH_HANS_LEARN_INDEX.subline, ZH_HANS_LEARN_INDEX.learnGroup, ZH_HANS_LEARN_INDEX.useCaseGroup, ZH_HANS_LEARN_INDEX.englishGroup]) {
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
      expect(count(own, /不是预测/g), section.slice(0, 40)).toBe(count(section, /not a (prediction|forecast)/gi));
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
    for (const path of COVERAGE["zh-hans"].filter((rule) => !rule.endsWith("/*"))) {
      const loc = path === "/" ? "https://sofinancelab.xyz/zh-hans" : `https://sofinancelab.xyz/zh-hans${path}`;
      expect(section).toContain(`(${loc})`);
    }
    expect(section).not.toContain("/zh-hans/pools/"); // the noindex pool pages are not listed
    expect(text.slice(0, text.indexOf("## Simplified Chinese pages"))).not.toContain("/zh-hans");
  });
});

/** Visible text of a server render: no scripts, tags, or entities. */
const visibleText = (html: string) =>
  html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");

/** Every internal link in a zh render goes to a covered zh page, or to an English page that has no zh version. */
function expectZhLinks(html: string) {
  for (const [anchor, href] of html.matchAll(/<a[^>]*href="(\/[^"#?]*)[^"]*"[^>]*>/g)) {
    if (/hrefLang="en"/i.test(anchor!)) continue; // the language switch goes to the English pair on purpose
    if (href!.startsWith("/zh-hans")) {
      expect(isCovered("zh-hans", href!.slice("/zh-hans".length) || "/"), href).toBe(true);
    } else {
      expect(isCovered("zh-hans", href!), `${href} has a zh page: link it`).toBe(false);
    }
  }
}

const zhParams = { params: Promise.resolve({ locale: "zh-hans" }) };
const enParams = { params: Promise.resolve({ locale: "en" }) };

describe("zh FAQ (B2)", () => {
  it("follows the English FAQ: same as-of date, section ids and question counts", () => {
    expect(ZH_HANS_FAQ_SOURCE_AS_OF, "English FAQ changed since this translation").toBe(FAQ_POOLS_AS_OF);
    expect(ZH_HANS_FAQ_SECTIONS.map((section) => [section.id, section.items.length])).toEqual(FAQ_SECTIONS.map((section) => [section.id, section.items.length]));
  });

  it("has the same numbers and disclaimers in every answer, and follows the copy rules", () => {
    ZH_HANS_FAQ_SECTIONS.forEach((section, s) => section.items.forEach((item, i) => {
      const en = FAQ_SECTIONS[s]!.items[i]!;
      const id = `${section.id}[${i}]`;
      expect(numbers(`${item.question} ${item.answer}`), id).toEqual(numbers(`${en.question} ${en.answer}`));
      expect(count(item.answer, /手续费不保证/g), id).toBe(count(en.answer, /Fees not guaranteed/g));
      expect(count(item.answer, /不是预测/g), id).toBe(count(en.answer, /not a prediction/gi));
      for (const text of [section.title, item.question, item.answer]) expect(chineseCopyViolations(text), text.slice(0, 40)).toEqual([]);
    }));
    for (const text of Object.values(ZH_HANS_FAQ_PAGE)) expect(chineseCopyViolations(text), text).toEqual([]);
    expect([...ZH_HANS_FAQ_PAGE.metaDescription].length).toBeLessThanOrEqual(80);
  });

  it("renders in Chinese with zh-Hans FAQPage JSON-LD matching the visible text and zh links", async () => {
    nav.pathname = "/zh-hans/faq";
    const html = renderZh(await FaqPage(zhParams));
    const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!.replace(/\\u003c/g, "<"));
    expect(jsonLd.inLanguage).toBe("zh-Hans");
    expect(jsonLd.url ?? jsonLd["@id"]).toContain("/zh-hans/faq");
    const items = ZH_HANS_FAQ_SECTIONS.flatMap((section) => section.items);
    expect(jsonLd.mainEntity.map((entry: { name: string }) => entry.name)).toEqual(items.map((item) => item.question));
    const text = visibleText(html);
    for (const item of items) expect(text).toContain(item.answer);
    expect(html).toContain(`<h1`);
    expect(text).toContain(ZH_HANS_FAQ_PAGE.title);
    expect(html).toContain('href="/zh-hans/docs"');
    expect(html).toContain(`href="/zh-hans${DOCS_ROUTES.risks}"`);
    expectZhLinks(html);
  });

  it("has a self canonical and hreflang on both languages", async () => {
    const zh = await faqMetadata(zhParams);
    const en = await faqMetadata(enParams);
    expect(zh.alternates).toEqual({ canonical: `/zh-hans/faq`, languages: { en: "/faq", "zh-Hans": "/zh-hans/faq", "x-default": "/faq" } });
    expect(en.alternates).toEqual({ ...zh.alternates, canonical: "/faq" });
    expect(zh.title).toBe(ZH_HANS_FAQ_PAGE.metaTitle);
  });
});

const DOCS_RENDERS = [
  ["getting-started", DocsIndexPage],
  ["fee-apr", DocsFeeAprPage],
  ["risks", DocsRisksPage],
  ["withdraw", DocsWithdrawPage],
  ["security", DocsSecurityPage],
] as const;

describe.each(DOCS_RENDERS)("zh docs %s (B2)", (slug, Page) => {
  const page = DOCS_PAGES.find((each) => each.slug === slug)!;
  const own = ZH_HANS_DOCS_PAGES[slug]!;

  it("translates the whole page: same numbers and disclaimers as English, copy rules, no stray English sentence", async () => {
    nav.pathname = `/zh-hans${page.href}`;
    const zh = visibleText(renderZh(await Page(zhParams)));
    nav.pathname = page.href;
    const en = visibleText(renderToStaticMarkup(await Page(enParams)));
    expect(numbers(zh)).toEqual(numbers(en));
    expect(count(zh, /手续费不保证/g)).toBe(count(en, /Fees not guaranteed/g));
    expect(count(zh, /不是预测/g)).toBe(count(en, /not a prediction/gi));
    expect(chineseCopyViolations(zh)).toEqual([]);
    expect(zh).toContain(own.title);
    expect(zh).toContain(own.description);
    for (const text of Object.values(own)) expect(chineseCopyViolations(text), text).toEqual([]);
    expect([...own.metaDescription].length).toBeLessThanOrEqual(80);
  });

  it("links zh pages where they exist, and marks English pages （英文）", async () => {
    nav.pathname = `/zh-hans${page.href}`;
    const html = renderZh(await Page(zhParams));
    expectZhLinks(html);
    for (const [, href, label] of html.matchAll(/<a[^>]*href="(\/(?!zh-hans)[^"#?]*)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
      const text = visibleText(label!).trim();
      if (/[\u4e00-\u9fff]/.test(text)) expect(text, href).toMatch(/（英文）$/);
    }
  });

  it("has a self canonical and hreflang on both languages", async () => {
    const zh = await docsPageMetadata(slug, "zh-hans");
    const en = await docsPageMetadata(slug, "en");
    expect(zh.alternates).toEqual({ canonical: `/zh-hans${page.href}`, languages: { en: page.href, "zh-Hans": `/zh-hans${page.href}`, "x-default": page.href } });
    expect(en.alternates).toEqual({ ...zh.alternates, canonical: page.href });
  });
});

describe("zh docs nav (B2)", () => {
  it("links every translated docs page in zh and only /docs/fees in English", () => {
    const nav = docsNav("zh-hans");
    expect(nav.map((entry) => entry.path)).toEqual(DOCS_PAGES.map((page) => page.href));
    for (const entry of nav) {
      if (ZH_HANS_DOCS_PAGES[entry.slug]) expect(entry.href, entry.slug).toBe(`/zh-hans${entry.path}`);
      else {
        expect(entry.href, entry.slug).toBe(entry.path);
        expect(entry.label, entry.slug).toMatch(/（英文）$/);
      }
    }
    expect(nav.filter((entry) => entry.href === entry.path).map((entry) => entry.slug)).toEqual(["fees"]);
  });

  it("labels the zh guides as their zh pages do, and the rest （英文）", () => {
    expect(ZH_HANS_GUIDE_LABELS).toEqual(Object.fromEntries(ZH_HANS_GUIDES.map((page) => [page.path, page.label])));
    for (const link of guidesNav("zh-hans")) {
      if (link.href.startsWith("/zh-hans")) expect(isCovered("zh-hans", link.href.slice("/zh-hans".length))).toBe(true);
      else expect(link.label, link.href).toMatch(/（英文）$/);
    }
  });
});

describe("zh blog index (B2)", () => {
  it("lists every zh article at its zh URL, with zh chrome and zh-Hans JSON-LD", async () => {
    nav.pathname = "/zh-hans/blog";
    const html = renderZh(await BlogIndexPage(zhParams));
    const t = getT("zh-hans", "guides");
    expect(html).toContain(t("blogIndexTitle"));
    for (const article of zhBlog) {
      expect(html).toContain(`href="/zh-hans/blog/${article.slug}"`);
      expect(html).toContain(article.title);
    }
    expect(html).toContain(t("readArticle"));
    // English-only posts are listed after the zh ones, linking the English page and marked （英文）.
    const englishOnly = listBlogArticles().filter((article) => !zhBlog.some((each) => each.slug === article.slug));
    expect(englishOnly.map((article) => article.slug)).toEqual([
      "tokenized-stocks-record-27-83b-november-2026",
      "anthropic-ant-record-close-xstocks-frxusd-same-stock-lp",
      "spacex-starship-double-catch-spcx-spcxx-pool",
      "strategy-855k-btc-mstr-mstrx-solana-pool",
      "solana-tokenized-stocks-235m-holders-raydium-10b",
      "anthropic-2t-nasdaq-100-entry-antx-solana-pools",
      "building-sofinance-same-stock-lp-and-ai-agent-on-solana",
      "micron-fq1-semi-rally-nvdax-solana-pools",
      "xstocks-hong-kong-88-stocks-onchain-liquidity",
      "oracle-fq2-ai-capex-stock-tokens",
      "base-95-more-tokenized-stocks",
      "wall-street-23x5-first-week-weekend-gap",
      "fed-broadcom-cpi-what-stock-token-holders-can-do",
      "boxabl-bxbl-tokenized-stock-solana",
      "bitcoin-quantum-scare-what-holders-can-do",
      "titan-equities-onchain-pools-vs-sunrise-rfq",
      "live-passive-market-making-share-denominated-alpha",
      "us-stocks-23-5-trading-tokenized-stocks-weekend",
    ]);
    expect(html).toContain(t("blogEnglishGroup"));
    for (const article of englishOnly) {
      expect(html).toMatch(new RegExp(`<a[^>]*href="/blog/${article.slug}"[^>]*>${article.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "(?:&#x27;|&apos;|')")}（英文）</a>`));
      expect(isCovered("zh-hans", `/blog/${article.slug}`)).toBe(false);
    }
    expectZhLinks(html);
    const text = visibleText(html);
    expect(chineseCopyViolations(text)).toEqual([]);
    expect(html).toContain('"inLanguage":"zh-Hans"');
  });

  it("has a self canonical and hreflang on both languages", async () => {
    const zh = await blogIndexMeta(zhParams);
    const en = await blogIndexMeta(enParams);
    expect(zh.alternates).toEqual({ canonical: `${getCanonicalSiteUrl()}/zh-hans/blog`, languages: { en: "/blog", "zh-Hans": "/zh-hans/blog", "x-default": "/blog" } });
    expect(en.alternates).toEqual({ ...zh.alternates, canonical: `${getCanonicalSiteUrl()}/blog` });
  });
});

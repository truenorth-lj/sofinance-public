import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pathname: "/learn", search: "", zh: [] as string[] }));
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname, useSearchParams: () => new URLSearchParams(state.search) }));
vi.mock("@/i18n/coverage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/i18n/coverage")>();
  return { ...actual, localesFor: (path: string) => actual.localesFor(path, { "zh-hans": state.zh }) };
});

const { LanguageSwitch } = await import("./language-switch");
const { LocaleProvider } = await import("@/i18n/locale-context");

function render(pathname: string, { zh = ["/learn"], search = "", locale = pathname.startsWith("/zh-hans") ? "zh-hans" : "en", list = false } = {}) {
  Object.assign(state, { pathname, zh, search });
  return renderToString(<LocaleProvider locale={locale as "en" | "zh-hans"}><LanguageSwitch list={list} /></LocaleProvider>);
}

function renderList(pathname: string) {
  Object.assign(state, { pathname, zh: ["/learn"], search: "" });
  return renderToString(<LocaleProvider locale="zh-hans"><LanguageSwitch list /></LocaleProvider>);
}

describe("LanguageSwitch", () => {
  it("renders nothing on a page without a translation (every page today)", () => {
    expect(render("/learn", { zh: [] })).toBe("");
    expect(render("/en/blog")).toBe("");
  });

  it("an English page: the trigger shows English; the menu lists English (checked) and 简体中文, each a link with lang/hrefLang", () => {
    const html = render("/en/learn");
    expect(html).toMatch(/aria-haspopup="menu" aria-expanded="false"[^>]*data-testid="language-switch-trigger"/);
    expect(html).toContain('<span class="max-sm:hidden">English</span>');
    expect(html).toContain('<span class="sm:hidden">EN</span>'); // phones: short name of the current language
    expect(html).toContain('role="menu"');
    expect(html).toMatch(/<a href="\/learn" lang="en" hrefLang="en" role="menuitemradio" aria-checked="true"[^>]*>.*?English<\/a>/);
    expect(html).toMatch(/<a href="\/zh-hans\/learn" lang="zh-Hans" hrefLang="zh-Hans" role="menuitemradio" aria-checked="false"[^>]*>.*?简体中文<\/a>/);
  });

  it("a zh page: the trigger shows 简体中文 and 简体中文 is checked; English links back to the English page", () => {
    const html = render("/zh-hans/learn");
    expect(html).toContain('<span class="max-sm:hidden">简体中文</span>');
    expect(html).toContain('<span class="sm:hidden">中文</span>');
    expect(html).toMatch(/<a href="\/learn" lang="en"[^>]*aria-checked="false"/);
    expect(html).toMatch(/<a href="\/zh-hans\/learn" lang="zh-Hans"[^>]*aria-checked="true"/);
  });

  it("the Menu-panel list form: the same two links, the current one aria-current, no popup", () => {
    const html = renderList("/zh-hans/learn");
    expect(html).not.toContain('role="menu"');
    expect(html).toContain('role="group"');
    expect(html).toMatch(/<a href="\/learn" lang="en" hrefLang="en" class="[^"]*">English<\/a>/);
    expect(html).toMatch(/<a href="\/zh-hans\/learn" lang="zh-Hans" hrefLang="zh-Hans" aria-current="true"[^>]*>.*?简体中文<\/a>/);
  });

  it("keeps hrefLang on an indexable pair and omits it when the zh page is noindex (/pools/*)", () => {
    const index = render("/pools", { zh: ["/pools", "/pools/*"] });
    expect(index).toMatch(/<a href="\/pools" lang="en" hrefLang="en"/);
    expect(index).toMatch(/<a href="\/zh-hans\/pools" lang="zh-Hans" hrefLang="zh-Hans"/);
    for (const list of [false, true]) {
      for (const pathname of ["/pools/tsla-tslax", "/zh-hans/pools/tsla-tslax"]) {
        const html = render(pathname, { zh: ["/pools", "/pools/*"], list });
        expect(html, pathname).toContain('href="/pools/tsla-tslax"');
        expect(html, pathname).toContain('href="/zh-hans/pools/tsla-tslax"');
        expect(html, pathname).toContain('lang="zh-Hans"');
        expect(html, pathname).not.toMatch(/hrefLang=/);
      }
    }
  });

  it("follows the rendered tree, not the URL: an untranslated /zh-hans URL renders the English 404 and no switch", () => {
    // Server prerender of the 404 and the client at the browser URL must render the same (nothing).
    expect(render("/en/_flag-off-not-found", { locale: "en" })).toBe("");
    expect(render("/zh-hans/blog/x", { locale: "en" })).toBe("");
  });

  it("server HTML links without the query (it is added on the client, see language-switch.menu.test.tsx); URL only, no cookie or storage", () => {
    expect(render("/learn", { search: "ref=x" })).toContain('href="/zh-hans/learn"');
    const source = (async () => (await import("node:fs")).readFileSync(new URL("./language-switch.tsx", import.meta.url), "utf8"))();
    return source.then((text) => expect(text).not.toMatch(/document\.cookie|localStorage|sessionStorage|navigator\.language/));
  });
});

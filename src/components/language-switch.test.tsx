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

function render(pathname: string, { zh = ["/learn"], search = "", locale = pathname.startsWith("/zh-hans") ? "zh-hans" : "en" } = {}) {
  Object.assign(state, { pathname, zh, search });
  return renderToString(<LocaleProvider locale={locale as "en" | "zh-hans"}><LanguageSwitch /></LocaleProvider>);
}

describe("LanguageSwitch", () => {
  it("renders nothing on a page without a translation (every page today)", () => {
    expect(render("/learn", { zh: [] })).toBe("");
    expect(render("/en/blog")).toBe("");
  });

  it("links an English page to its zh pair, labelled in Chinese with lang/hrefLang", () => {
    const html = render("/en/learn");
    expect(html).toContain('href="/zh-hans/learn"');
    expect(html).toContain('lang="zh-Hans"');
    expect(html).toContain('hrefLang="zh-Hans"');
    expect(html).toContain('aria-label="简体中文"');
    expect(html).toContain(">中文</span>");
    expect(html).toContain(">简体中文</span>");
  });

  it("links a zh page back to English, with the zh label", () => {
    const html = render("/zh-hans/learn");
    expect(html).toContain('href="/learn"');
    expect(html).toContain('lang="en"');
    expect(html).toContain('aria-label="English"');
    expect(html).toContain(">EN</span>");
  });

  it("follows the rendered tree, not the URL: an untranslated /zh-hans URL renders the English 404 and no switch", () => {
    // Server prerender of the 404 and the client at the browser URL must render the same (nothing).
    expect(render("/en/_flag-off-not-found", { locale: "en" })).toBe("");
    expect(render("/zh-hans/blog/x", { locale: "en" })).toBe("");
  });

  it("keeps the query string and uses only the URL (no cookie, no storage)", () => {
    expect(render("/learn", { search: "ref=x" })).toContain('href="/zh-hans/learn?ref=x"');
    const source = (async () => (await import("node:fs")).readFileSync(new URL("./language-switch.tsx", import.meta.url), "utf8"))();
    return source.then((text) => expect(text).not.toMatch(/document\.cookie|localStorage|sessionStorage|navigator\.language/));
  });
});

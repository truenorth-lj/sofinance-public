import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pathname: "/learn", search: "", zh: [] as string[] }));
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname, useSearchParams: () => new URLSearchParams(state.search) }));
vi.mock("@/i18n/coverage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/i18n/coverage")>();
  return { ...actual, localesFor: (path: string) => actual.localesFor(path, { "zh-hans": state.zh }) };
});

const { LanguageSwitch } = await import("./language-switch");
const { I18nProvider } = await import("@/i18n/client");
const { messagesFor } = await import("@/i18n/messages");

function render(locale: "en" | "zh-hans", pathname: string, { zh = ["/learn"], search = "" } = {}) {
  Object.assign(state, { pathname, zh, search });
  return renderToString(
    <I18nProvider locale={locale} messages={messagesFor(locale, ["common"])}>
      <LanguageSwitch />
    </I18nProvider>,
  );
}

describe("LanguageSwitch", () => {
  it("renders nothing on a page without a translation (every page today)", () => {
    expect(render("en", "/learn", { zh: [] })).toBe("");
    expect(render("en", "/en/blog")).toBe("");
  });

  it("links an English page to its zh pair, labelled in Chinese with lang/hrefLang", () => {
    const html = render("en", "/en/learn");
    expect(html).toContain('href="/zh-hans/learn"');
    expect(html).toContain('lang="zh-Hans"');
    expect(html).toContain('hrefLang="zh-Hans"');
    expect(html).toContain(">简体中文</a>");
    expect(html).toContain('aria-label="Language"');
  });

  it("links a zh page back to English, with the zh label", () => {
    const html = render("zh-hans", "/zh-hans/learn");
    expect(html).toContain('href="/learn"');
    expect(html).toContain('lang="en"');
    expect(html).toContain(">English</a>");
    expect(html).toContain('aria-label="语言"');
  });

  it("keeps the query string and uses only the URL (no cookie, no storage)", () => {
    expect(render("en", "/learn", { search: "ref=x" })).toContain('href="/zh-hans/learn?ref=x"');
    const source = (async () => (await import("node:fs")).readFileSync(new URL("./language-switch.tsx", import.meta.url), "utf8"))();
    return source.then((text) => expect(text).not.toMatch(/document\.cookie|localStorage|sessionStorage|navigator\.language/));
  });
});

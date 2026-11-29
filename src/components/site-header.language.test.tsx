import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ pathname: "/learn", zh: [] as string[] }));
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/coverage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/i18n/coverage")>();
  return { ...actual, localesFor: (path: string) => actual.localesFor(path, { "zh-hans": state.zh }) };
});

const { SiteHeader } = await import("./site-header");

function header(zh: string[]) {
  state.zh = zh;
  return renderToString(<SiteHeader />);
}

describe("SiteHeader language switch", () => {
  it("adds nothing to the header while the page has no translation", () => {
    const html = header([]);
    expect(html).not.toContain("language-switch");
    expect(html).toContain('<span class="max-[374px]:hidden">Menu</span>');
  });

  it("shows the switch top-right in the mobile row and drops the Menu word on mobile to make room", () => {
    const html = header(["/learn"]);
    expect(html).toContain('data-testid="language-switch"');
    expect(html.indexOf("language-switch")).toBeLessThan(html.indexOf('data-testid="nav-menu"'));
    expect(html).toContain('<span class="max-sm:hidden">Menu</span>');
  });

  it("moves the switch into the Menu panel below 375px, where the row (logo, two wallets, Menu) is already flush", () => {
    const html = header(["/learn"]);
    const row = html.slice(0, html.indexOf('data-testid="nav-menu"'));
    const panel = html.slice(html.indexOf("<nav"));
    expect(row).toMatch(/data-testid="language-switch" class="[^"]*max-\[374px\]:hidden/);
    expect(panel).toMatch(/data-testid="language-switch" role="group"[^>]*class="[^"]*col-span-2 min-\[375px\]:hidden/);
    // Row: the dropdown (trigger + menu); panel: the inline list, no second popup.
    expect(row).toContain('role="menu"');
    expect(panel).not.toContain('role="menu"');
  });
});

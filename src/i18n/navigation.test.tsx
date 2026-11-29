import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

const { useLocale, usePathnameWithoutLocale, usePublicPathname } = await import("./navigation");

function render(hook: () => string, raw: string) {
  pathname.current = raw;
  function Probe() {
    return <span>{hook()}</span>;
  }
  return renderToString(<Probe />).replace(/^<span>|<\/span>$/g, "");
}

describe("usePublicPathname (analytics $pathname)", () => {
  it("hides only the proxy's internal /en segment", () => {
    for (const [raw, expected] of [["/en/learn", "/learn"], ["/en/learn/x", "/learn/x"], ["/en", "/"], ["/learn", "/learn"], ["/app/portfolio", "/app/portfolio"]] as const) {
      expect(render(usePublicPathname, raw), raw).toBe(expected);
    }
  });

  it("keeps /zh-hans, so Chinese pageviews stay distinguishable without a locale property", () => {
    expect(render(usePublicPathname, "/zh-hans/learn")).toBe("/zh-hans/learn");
    expect(render(usePublicPathname, "/zh-hans")).toBe("/zh-hans");
  });
});

describe("usePathnameWithoutLocale (which page is this)", () => {
  it("is the same page path in every locale", () => {
    for (const raw of ["/learn", "/en/learn", "/zh-hans/learn"]) expect(render(usePathnameWithoutLocale, raw), raw).toBe("/learn");
    expect(render(usePathnameWithoutLocale, "/zh-hans")).toBe("/");
  });
});

describe("useLocale", () => {
  it("reads the locale from the URL", () => {
    for (const [raw, expected] of [["/learn", "en"], ["/en/learn", "en"], ["/zh-hans/learn", "zh-hans"], ["/zh-hans", "zh-hans"], ["/zh-hansx", "en"]] as const) {
      expect(render(useLocale, raw), raw).toBe(expected);
    }
  });
});

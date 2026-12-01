import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

const { usePathnameWithoutLocale, usePublicPathname } = await import("./navigation");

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

  it("maps the internal /app/rwa-pairs (server prerender of /pools) to /pools, so server and browser agree", () => {
    for (const raw of ["/en/app/rwa-pairs", "/zh-hans/app/rwa-pairs", "/app/rwa-pairs", "/pools", "/zh-hans/pools"]) {
      expect(render(usePathnameWithoutLocale, raw), raw).toBe("/pools");
    }
    // Only the list page: pool detail pages and other app routes keep their own path.
    expect(render(usePathnameWithoutLocale, "/en/pools/tsla-tslax-meteora")).toBe("/pools/tsla-tslax-meteora");
    expect(render(usePathnameWithoutLocale, "/en/app/rwa-pairs/x")).toBe("/app/rwa-pairs/x");
    expect(render(usePathnameWithoutLocale, "/en/app/portfolio")).toBe("/app/portfolio");
  });
});


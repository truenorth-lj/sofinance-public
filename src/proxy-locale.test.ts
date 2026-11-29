import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { FLAG_OFF_NOT_FOUND_PATH } from "@/lib/flagged-pages";
import { REGION_NOTICE_COOKIE } from "@/lib/region-notice";
import { config, proxy } from "./proxy";

function run(path: string, headers: Record<string, string> = {}) {
  return proxy(new NextRequest(`https://sofinancelab.xyz${path}`, { headers: { host: "sofinancelab.xyz", ...headers } }));
}

const rewrittenTo = (response: Response) => {
  const target = response.headers.get("x-middleware-rewrite");
  return target ? new URL(target).pathname : null;
};

describe("proxy locale step", () => {
  it("rewrites English pages into [locale] without changing the browser URL", () => {
    expect(rewrittenTo(run("/"))).toBe("/en");
    expect(rewrittenTo(run("/learn/what-is-a-same-stock-lp-pool"))).toBe("/en/learn/what-is-a-same-stock-lp-pool");
    expect(rewrittenTo(run("/app/portfolio"))).toBe("/en/app/portfolio");
    expect(rewrittenTo(run("/pools"))).toBe("/en/app/rwa-pairs");
    for (const path of ["/", "/learn"]) expect(run(path).headers.get("location")).toBeNull();
  });

  it("keeps the query string on rewrites and redirects", () => {
    const target = run("/app/portfolio?view=performance").headers.get("x-middleware-rewrite");
    expect(new URL(target!).search).toBe("?view=performance");
    expect(run("/en/app/portfolio?view=performance").headers.get("location")).toBe("https://sofinancelab.xyz/app/portfolio?view=performance");
  });

  it("308s /en/* to the unprefixed URL", () => {
    const response = run("/en/learn");
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("https://sofinancelab.xyz/learn");
  });

  it("sends every /zh-hans path to the missing route (real 404) while nothing is translated", () => {
    for (const path of ["/zh-hans", "/zh-hans/learn/what-is-a-same-stock-lp-pool", "/zh-hans/app/portfolio", "/zh-hans/pools/tslax-tsla"]) {
      expect(rewrittenTo(run(path)), path).toBe(`/en${FLAG_OFF_NOT_FOUND_PATH}`);
    }
  });

  it("does not switch language from Accept-Language or geo, and adds no Vary or new cookie", () => {
    const response = run("/", { "accept-language": "zh-CN,zh;q=0.9", "cf-ipcountry": "CN", "x-vercel-ip-country": "CN" });
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(rewrittenTo(response)).toBe("/en");
    expect(response.headers.get("vary") ?? "").not.toMatch(/accept-language/i);
    const cookies = response.headers.getSetCookie().map((cookie) => cookie.split("=")[0]);
    expect(cookies.filter((name) => name !== REGION_NOTICE_COOKIE)).toEqual([]);
  });

  it("leaves non-page paths exactly as before (no locale rewrite)", () => {
    for (const path of ["/server.json", "/manifest.webmanifest", "/.well-known/mcp/server-card.json"]) {
      expect(rewrittenTo(run(path)), path).toBeNull();
    }
  });
});

describe("proxy matcher", () => {
  const matches = (path: string) => config.matcher.some((source) => new RegExp(`^${source}$`).test(path));

  it("skips /api and /lumen as whole segments only", () => {
    for (const path of ["/api", "/api/health", "/lumen", "/lumen/i/v0/e/"]) expect(matches(path), path).toBe(false);
    for (const path of ["/apix/learn", "/lumenx", "/", "/learn", "/zh-hans/app"]) expect(matches(path), path).toBe(true);
  });
});

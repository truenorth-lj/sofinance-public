import { readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { config as proxyConfig } from "@/proxy";
import { isNonPagePath, localeInternalPath, localeRoute, NON_PAGE_FILE_EXTENSIONS, stripLocale } from "./routing";

function publicFiles(dir = "public"): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? publicFiles(path) : [`/${relative("public", path)}`];
  });
}

/** File extensions the proxy matcher already skips. A new extension in public/ must be reviewed (and added here). */
const MATCHER_SKIPPED_PUBLIC_EXTENSIONS = [".png", ".ico", ".svg"];

describe("localeRoute", () => {
  it("serves English pages unprefixed and keeps the public path for the rest of the proxy", () => {
    for (const path of ["/", "/learn", "/learn/what-is-a-same-stock-lp-pool", "/blog/dex-evolution", "/pools", "/pools/tslax-tsla",
      "/app", "/app/portfolio", "/app/sign/abc", "/docs/fee-apr", "/terms", "/english", "/enx", "/zh-hansx"]) {
      expect(localeRoute(path)).toEqual({ kind: "page", locale: "en", path });
    }
  });

  it("keeps page params that contain a dot on the page path (sign tokens are <data>.<signature>)", () => {
    for (const path of ["/app/sign/eyJhIjoxfQ.c2ln", "/sign/abc.def", "/app/sign/two.parts", "/pools/a.b"]) {
      expect(localeRoute(path), path).toEqual({ kind: "page", locale: "en", path });
    }
  });

  it("308s /en and /en/* to the single unprefixed English URL", () => {
    expect(localeRoute("/en")).toEqual({ kind: "redirect", to: "/" });
    expect(localeRoute("/en/learn")).toEqual({ kind: "redirect", to: "/learn" });
    expect(localeRoute("/en/app/portfolio")).toEqual({ kind: "redirect", to: "/app/portfolio" });
  });

  it("answers every /zh-hans path as missing (real 404) while no zh area is translated", () => {
    for (const path of ["/zh-hans", "/zh-hans/learn", "/zh-hans/learn/what-is-a-same-stock-lp-pool", "/zh-hans/app/portfolio",
      "/zh-hans/pools/tslax-tsla", "/zh-hans/fees", "/zh-hans/nope"]) {
      expect(localeRoute(path)).toEqual({ kind: "missing" });
    }
  });

  it("never touches API, relay, Next assets, metadata routes or files", () => {
    for (const path of ["/api", "/api/health", "/api/internal/revalidate", "/lumen", "/lumen/i/v0/e", "/_next/static/chunks/a.js",
      "/_next/image", "/.well-known/mcp/server-card.json", "/.well-known/mcp", "/server.json", "/manifest.webmanifest",
      "/sitemap.xml", "/robots.txt", "/llms.txt", "/favicon.ico", "/icon.svg", "/apple-icon.png", "/og.png"]) {
      expect(isNonPagePath(path), path).toBe(true);
      expect(localeRoute(path), path).toEqual({ kind: "file" });
    }
  });

  it("leaves every public/ file alone", () => {
    const files = publicFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(localeRoute(file), file).toEqual({ kind: "file" });
  });

  it("fails when public/ gets a file type the proxy matcher does not skip", () => {
    const extensions = new Set(publicFiles().map((file) => extname(file).toLowerCase()));
    for (const extension of extensions) {
      expect(MATCHER_SKIPPED_PUBLIC_EXTENSIONS, extension).toContain(extension);
      expect(NON_PAGE_FILE_EXTENSIONS as readonly string[], extension).toContain(extension.slice(1));
    }
    const matcher = proxyConfig.matcher.join(" ");
    for (const extension of MATCHER_SKIPPED_PUBLIC_EXTENSIONS) expect(matcher).toContain(`\\${extension}$`);
  });
});

describe("localeInternalPath", () => {
  it("maps public paths into the [locale] tree", () => {
    expect(localeInternalPath("en", "/")).toBe("/en");
    expect(localeInternalPath("en", "/learn/x")).toBe("/en/learn/x");
    expect(localeInternalPath("en", "/app/portfolio")).toBe("/en/app/portfolio");
  });

  it("serves exactly /pools from the pools list route (was the next.config beforeFiles rewrite)", () => {
    expect(localeInternalPath("en", "/pools")).toBe("/en/app/rwa-pairs");
    expect(localeInternalPath("en", "/pools/tslax-tsla")).toBe("/en/pools/tslax-tsla");
  });
});

describe("stripLocale", () => {
  it("drops a locale segment and nothing else", () => {
    expect(stripLocale("/en")).toBe("/");
    expect(stripLocale("/en/learn/x")).toBe("/learn/x");
    expect(stripLocale("/zh-hans/app/portfolio")).toBe("/app/portfolio");
    expect(stripLocale("/learn")).toBe("/learn");
    expect(stripLocale("/english")).toBe("/english");
    expect(stripLocale("/")).toBe("/");
  });
});

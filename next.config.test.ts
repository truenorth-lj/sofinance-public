import { describe, expect, it } from "vitest";
import { nextConfig } from "./next.config";
import { sentryBuildOptions, sentrySourceMapsEnabled } from "./src/lib/sentry/build";

describe("legacy page redirects", () => {
  it("permanently maps former UI paths onto /app", async () => {
    const redirects = nextConfig.redirects ? await nextConfig.redirects() : [];
    expect(redirects).toEqual(
      expect.arrayContaining([
        { source: "/rwa-pairs", destination: "/pools", permanent: true },
        { source: "/app/rwa-pairs", destination: "/pools", permanent: true },
        { source: "/position-performance", destination: "/app/portfolio?view=performance", permanent: true },
        { source: "/app/position-performance", destination: "/app/portfolio?view=performance", permanent: true },
        { source: "/ai", destination: "/app/ai", permanent: true },
        { source: "/sign/:token", destination: "/app/sign/:token", permanent: true },
      ]),
    );
  });
});

describe("canonical /pools list", () => {
  it("308s /app/rwa-pairs and /rwa-pairs to /pools, rewrites exact /pools, and does not catch slug pages", async () => {
    const redirects = nextConfig.redirects ? await nextConfig.redirects() : [];
    expect(redirects).toEqual(
      expect.arrayContaining([
        { source: "/app/rwa-pairs", destination: "/pools", permanent: true },
        { source: "/rwa-pairs", destination: "/pools", permanent: true },
        { source: "/use-cases", destination: "/learn", permanent: false },
      ]),
    );
    const sources = redirects.map((entry) => entry.source);
    expect(sources).not.toContain("/pools");
    expect(sources).not.toContain("/pools/:slug");
    expect(sources).not.toContain("/pools/:path*");
    expect(sources).not.toContain("/use-cases/:slug");
    expect(sources).not.toContain("/use-cases/:path*");
    expect(sources.some((source) => source.startsWith("/pools/") || source.startsWith("/use-cases/"))).toBe(false);

    const rewrites = nextConfig.rewrites ? await nextConfig.rewrites() : [];
    if (Array.isArray(rewrites)) throw new Error("expected beforeFiles/afterFiles rewrites");
    // Exact /pools → /app/rwa-pairs moved into the proxy's locale step (src/i18n/routing.test.ts covers it).
    expect(rewrites.beforeFiles ?? []).toEqual([
      { source: "/agent/agent-manifest.json", destination: "/api/agent-published/manifest" },
      { source: "/agent/sofinance_desk.network.json", destination: "/api/agent-published/network" },
    ]);
  });
});

describe("renamed docs pages", () => {
  it("sends /docs/yield-and-apr to /docs/fee-apr with a real 301", async () => {
    const redirects = nextConfig.redirects ? await nextConfig.redirects() : [];
    const rename = redirects.find((entry) => entry.source === "/docs/yield-and-apr");
    expect(rename).toEqual({ source: "/docs/yield-and-apr", destination: "/docs/fee-apr", statusCode: 301 });
    expect(rename).not.toHaveProperty("permanent");
  });
});

describe("PostHog first-party relay", () => {
  it("rewrites /lumen to PostHog and skips the trailing-slash redirect its ingest paths need", async () => {
    const rewrites = nextConfig.rewrites ? await nextConfig.rewrites() : [];
    const list = Array.isArray(rewrites)
      ? rewrites
      : [...(rewrites.beforeFiles ?? []), ...(rewrites.afterFiles ?? []), ...(rewrites.fallback ?? [])];
    expect(list).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: "/lumen/:path*", destination: expect.stringMatching(/^https:\/\/(us|eu)\.i\.posthog\.com\/:path\*$/) }),
      expect.objectContaining({ source: "/lumen/static/:path*" }),
      expect.objectContaining({ source: "/lumen/array/:path*" }),
    ]));
    expect(nextConfig.skipTrailingSlashRedirect).toBe(true);
  });
});

describe("Sentry source-map upload gating", () => {
  it("disables upload unless auth token, org, and project are all set", () => {
    expect(sentrySourceMapsEnabled({})).toBe(false);
    expect(sentrySourceMapsEnabled({ authToken: "t", org: "o" })).toBe(false);
    expect(sentrySourceMapsEnabled({ authToken: "t", org: "o", project: "p" })).toBe(true);
    expect(sentryBuildOptions({}).sourcemaps.disable).toBe(true);
    expect(sentryBuildOptions({ authToken: "t", org: "o", project: "p" }).sourcemaps.disable).toBe(false);
    expect(sentryBuildOptions({ authToken: "t", org: "o", project: "p" }).sourcemaps.delete).toBe(true);
    expect(sentryBuildOptions({}).sourcemaps).not.toHaveProperty("delete");
    expect(sentryBuildOptions({}).release.create).toBe(false);
  });

  it("does not upload when the auth token is missing, even if org and project are set", () => {
    expect(sentrySourceMapsEnabled({ org: "o", project: "p" })).toBe(false);
    expect(sentryBuildOptions({ org: "sofinance", project: "sofinance-public" }).sourcemaps.disable).toBe(true);
  });
});

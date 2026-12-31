import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { sentryBuildOptions } from "./src/lib/sentry/build";
import { posthogRelayRewrites } from "./src/lib/analytics/relay";

export const nextConfig: NextConfig = {
  reactCompiler: true,
  // @sofinance/engine is a workspace package shipping TypeScript source.
  transpilePackages: ["@sofinance/engine"],
  // Client-visible deployment environment ("preview" enables SOL input on previews only; see feature-flags.ts).
  // NEXT_PUBLIC_SOFI_BUILD_ID is derived from Railway/Vercel commit SHAs already present at build
  // (RAILWAY_GIT_COMMIT_SHA is a web Dockerfile ARG). Used to cap deploy-skew reloads once per build.
  env: {
    NEXT_PUBLIC_SOFI_DEPLOY_ENV: process.env.VERCEL_ENV ?? "",
    NEXT_PUBLIC_SOFI_BUILD_ID:
      process.env.RAILWAY_GIT_COMMIT_SHA
      || process.env.VERCEL_GIT_COMMIT_SHA
      || "",
  },
  // PostHog's ingest paths end in "/" (e.g. /i/v0/e/). Without this, Next would 308 them before the
  // relay rewrite. Page trailing-slash redirects are kept in src/proxy.ts instead.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return {
      // `/pools` → `/app/rwa-pairs` is done by the proxy's locale step (src/i18n/routing.ts `localeInternalPath`):
      // beforeFiles runs after the proxy, which has already added the locale. Redirects run first and are not
      // re-applied to rewritten paths, so it still does not loop with the /app/rwa-pairs → /pools 308 below.
      afterFiles: posthogRelayRewrites(process.env.NEXT_PUBLIC_POSTHOG_HOST),
    };
  },
  async headers() {
    const sitemapHeaders = [
      { key: "Content-Type", value: "application/xml; charset=utf-8" },
      { key: "Cache-Control", value: "public, max-age=300, s-maxage=900, stale-while-revalidate=3600" },
      { key: "CDN-Cache-Control", value: "public, s-maxage=900, stale-while-revalidate=3600" },
      { key: "Vary", value: "Accept-Encoding" },
    ];
    return [
      { source: "/sitemap.xml", headers: sitemapHeaders },
      { source: "/sitemap-index.xml", headers: sitemapHeaders },
      { source: "/sitemap-0.xml", headers: sitemapHeaders },
    ];
  },
  async redirects() {
    return [
      { source: "/rwa-pairs", destination: "/pools", permanent: true },
      { source: "/app/rwa-pairs", destination: "/pools", permanent: true },
      { source: "/position-performance", destination: "/app/portfolio?view=performance", permanent: true },
      { source: "/app/position-performance", destination: "/app/portfolio?view=performance", permanent: true },
      { source: "/ai", destination: "/app/ai", permanent: true },
      { source: "/sign/:token", destination: "/app/sign/:token", permanent: true },
      // Exact paths only: /pools/{slug} and /use-cases/{slug} must not be caught.
      { source: "/use-cases", destination: "/learn", permanent: false },
      // Renamed docs page (SEO Phase 1): a real 301 (Next's `permanent` sends 308) so links and search results move.
      { source: "/docs/yield-and-apr", destination: "/docs/fee-apr", statusCode: 301 },
    ];
  },
};

export default withSentryConfig(nextConfig, sentryBuildOptions({
  authToken: process.env.SENTRY_AUTH_TOKEN,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  ci: process.env.CI,
}));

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
  async headers() {
    const cors = [{ key: "Access-Control-Allow-Origin", value: "*" }];
    const agentJson = [
      "/agent/agent-manifest.json",
      "/agent/sofinance_desk.network.json",
      "/agent/links.json",
      "/agent/agent-mcp.json",
      "/agent/.well-known/nsdeploy.json",
      "/agent/.well-known/nsdeploy-agent.json",
      "/agent/bridge/agent-manifest.json",
    ];
    return [
      ...agentJson.map((source) => ({ source, headers: cors })),
      {
        source: "/agent/runtime/sandbox-worker.js",
        headers: [{
          key: "Content-Security-Policy",
          value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
        }],
      },
    ];
  },
  async rewrites() {
    return {
      // `/pools` → `/app/rwa-pairs` is done by the proxy's locale step (src/i18n/routing.ts `localeInternalPath`):
      // beforeFiles runs after the proxy, which has already added the locale. Redirects run first and are not
      // re-applied to rewritten paths, so it still does not loop with the /app/rwa-pairs → /pools 308 below.
      // The committed agent files keep the production HTTPS MCP URL. These rewrites serve
      // that URL, and allowed_peers, for the host that requested the page.
      beforeFiles: [
        { source: "/agent/agent-manifest.json", destination: "/api/agent-published/manifest" },
        { source: "/agent/sofinance_desk.network.json", destination: "/api/agent-published/network" },
      ],
      afterFiles: posthogRelayRewrites(process.env.NEXT_PUBLIC_POSTHOG_HOST),
    };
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

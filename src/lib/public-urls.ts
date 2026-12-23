/** Path prefix for the product UI after the marketing landing took `/`. */
const APP_PATH = "/app";

export const APP_ROUTES = {
  home: `${APP_PATH}/portfolio`,
  portfolioRecovery: `${APP_PATH}/portfolio/recovery`,
  plan: `${APP_PATH}/plan`,
  rwaPairs: "/pools",
  positionPerformance: `${APP_PATH}/position-performance`,
  ai: `${APP_PATH}/ai`,
} as const;

export const SIGN_PATH = `${APP_PATH}/sign`;

/** Canonical production origin. Used by sitemap/robots when NEXT_PUBLIC_APP_URL is unset. */
export const CANONICAL_SITE_URL = "https://sofinancelab.xyz";

/**
 * Origin for absolute links we hand out (MCP config URL, MCP `signUrl`, deep links).
 *
 * 1. NEXT_PUBLIC_APP_URL when set.
 * 2. Vercel preview/development deployments point at themselves (VERCEL_URL):
 *    their sign tokens are bound to that deployment's secret.
 * 3. Any other Vercel deployment (production) uses CANONICAL_SITE_URL, never the
 *    per-deployment `*.vercel.app` host, which is protected and pinned to one build.
 * 4. Off Vercel (no VERCEL_URL): "" so callers emit root-relative paths.
 */
export function getPublicBaseUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");

  const vercel = process.env.VERCEL_URL?.trim();
  if (!vercel) return "";
  const vercelEnv = process.env.VERCEL_ENV?.trim();
  if (vercelEnv !== "preview" && vercelEnv !== "development") return CANONICAL_SITE_URL;
  const host = vercel.replace(/\/$/, "");
  return host.startsWith("http") ? host : `https://${host}`;
}

/** Origin for SEO metadata. Prefers NEXT_PUBLIC_APP_URL; never VERCEL_URL (preview hosts). */
export function getCanonicalSiteUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  return CANONICAL_SITE_URL;
}

export function buildSignPath(signToken: string): string {
  return `${SIGN_PATH}/${signToken}`;
}

/** Absolute (or root-relative) URL emitted by MCP `prepare_*` tools. */
export function buildSignUrl(signToken: string): string {
  const path = buildSignPath(signToken);
  const base = getPublicBaseUrl();
  return base ? `${base}${path}` : path;
}

export function buildOpenPositionPath(poolId: string): string {
  return `${APP_ROUTES.rwaPairs}?openPool=${encodeURIComponent(poolId)}`;
}

/** Deep link that opens the share calculator for a pool on /pools. */
export function buildCalculatePath(poolId: string): string {
  return `${APP_ROUTES.rwaPairs}?calc=${encodeURIComponent(poolId)}`;
}

/** Deep link that opens the add-liquidity modal on /pools. */
export function buildOpenPositionUrl(poolId: string): string {
  const path = buildOpenPositionPath(poolId);
  const base = getPublicBaseUrl();
  return base ? `${base}${path}` : path;
}

/**
 * Plan page for a specific pool. `pair` is a display label only; `protocol` (the pool's DEX id) lets the page show that
 * DEX's terms before the pool list loads, or for a pool the list no longer carries.
 */
export function buildPlanPath(input: { poolId: string; pair?: string; protocol?: string }): string {
  const params = new URLSearchParams({ pool: input.poolId });
  if (input.pair) params.set("pair", input.pair);
  if (input.protocol) params.set("protocol", input.protocol);
  return `${APP_ROUTES.plan}?${params}`;
}

/** User-facing documentation (public site, English). */
const DOCS_PATH = "/docs";

export const DOCS_ROUTES = {
  home: DOCS_PATH,
  gettingStarted: DOCS_PATH,
  feeApr: `${DOCS_PATH}/fee-apr`,
  risks: `${DOCS_PATH}/risks`,
  fees: `${DOCS_PATH}/fees`,
  withdraw: `${DOCS_PATH}/withdraw`,
  security: `${DOCS_PATH}/security`,
} as const;

/** Long-form articles (public site, English). Add a file in `content/blog/` to publish. */
const BLOG_PATH = "/blog";

export const BLOG_ROUTES = {
  home: BLOG_PATH,
} as const;

export function blogArticlePath(slug: string): string {
  return `${BLOG_PATH}/${slug}`;
}

/** Guide pages answering common questions directly (public site, English): pricing, beginner guides, use cases. */
export const GUIDE_ROUTES = {
  fees: "/fees",
  learn: "/learn",
  whatIsSameStock: "/learn/what-is-a-same-stock-lp-pool",
  howToOpen: "/learn/how-to-open-an-lp-position",
  impermanentLoss: "/learn/impermanent-loss-on-same-stock-pools",
  tslaUseCase: "/use-cases/tsla-same-stock-lp",
  spcxUseCase: "/use-cases/spcx-same-stock-lp",
} as const;

/** Plain-language Q&A page (public site, English). */
export const FAQ_ROUTE = "/faq";

/** Public intro for the CoinGecko RWA MCP server. */
export const MCP_ROUTE = "/mcp";

/** Plain-text site summary for AI assistants (https://llmstxt.org). */
export const LLMS_TXT_ROUTE = "/llms.txt";

/** Legal pages (public site, English). */
export const LEGAL_ROUTES = {
  terms: "/terms",
  /** Draft (PR-7): not linked from the footer or listed in the sitemap until LJ approves it. */
  privacy: "/privacy",
} as const;

/** Public, indexable per-pool pages (SSR facts; the app still opens via ?openPool=). */
const POOLS_PATH = "/pools";

export function publicPoolPath(slug: string): string {
  return `${POOLS_PATH}/${slug}`;
}

type QueryValue = string | string[] | undefined;

export function firstQueryValue(value: QueryValue): string {
  return Array.isArray(value) ? value[0] || "" : value || "";
}

/**
 * Canonical `?openPool=<id>`, or the legacy `?pool=<id>&open=1` form still used by old MCP and shared links.
 * `?openPool=` wins when both are present. `?pool=` alone does not open.
 */
export function parseOpenPoolParam(query: {
  openPool?: QueryValue;
  pool?: QueryValue;
  open?: QueryValue;
}): string {
  return firstQueryValue(query.openPool) || (firstQueryValue(query.open) === "1" ? firstQueryValue(query.pool) : "");
}

/** `?calc=<id>`: open the share calculator for that pool once it is listed. */
export function parseCalcParam(query: { calc?: QueryValue }): string {
  return firstQueryValue(query.calc);
}

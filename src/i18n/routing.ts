import { DEFAULT_LOCALE, LOCALES, PREFIXED_LOCALES, type Locale } from "./config";
import { COVERAGE, isCovered, prerenderedLocales, type Coverage } from "./coverage";

const LOCALE_SEGMENTS: readonly string[] = LOCALES;

/**
 * How the proxy treats one request path (locale step). Pure, so every rule is unit-tested in routing.test.ts.
 *
 * - `file`: not a page (API, PostHog relay, Next assets, metadata routes, `public/` files). Left exactly as today.
 * - `redirect`: `/en` and `/en/*` → the unprefixed URL (308), so English has one public URL.
 * - `missing`: a prefixed path whose page is not translated (not in `coverage.ts`) → rewrite to a missing route for a
 *   real 404 status (target path under `notFoundLocale`; the 404 page itself is still English, see src/proxy.ts). (A page-level `notFound()` would stream as 200 under the
 *   root Suspense; see src/lib/flagged-pages.ts.)
 * - `page`: a page in `locale`; `path` is the locale-free public path the rest of the proxy works on.
 */
type LocaleRoute =
  | { readonly kind: "file" }
  | { readonly kind: "redirect"; readonly to: string }
  | { readonly kind: "missing"; readonly locale: Locale }
  | { readonly kind: "page"; readonly locale: Locale; readonly path: string };

/** Path prefixes that are never pages. The proxy matcher already skips most; this list is the explicit guarantee. */
const NON_PAGE_PREFIXES = ["/api", "/lumen", "/_next", "/.well-known"] as const;

/** Top-level non-page files served by route handlers or metadata routes. */
const NON_PAGE_FILES = new Set([
  "/server.json",
  "/manifest.webmanifest",
  "/sitemap.xml",
  "/sitemap-index.xml",
  "/sitemap-0.xml",
  "/robots.txt",
  "/llms.txt",
]);

/**
 * File types served outside `[locale]`: everything in `public/` (png, svg, ico) and the metadata/route-handler files
 * (xml, txt, json, webmanifest). A known list, not "any dot": page params can contain dots (sign tokens are
 * `<data>.<signature>`), and those must still get the locale rewrite. routing.test.ts fails when `public/` gains a
 * type that is not listed here and in the proxy matcher.
 */
export const NON_PAGE_FILE_EXTENSIONS = ["png", "svg", "ico", "xml", "txt", "json", "webmanifest", "js", "mjs", "css", "html", "md", "map"] as const;
const FILE_EXTENSION = new RegExp(`\\.(${NON_PAGE_FILE_EXTENSIONS.join("|")})$`, "i");

function underPrefix(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function isNonPagePath(path: string): boolean {
  return NON_PAGE_PREFIXES.some((prefix) => underPrefix(path, prefix)) || NON_PAGE_FILES.has(path) || FILE_EXTENSION.test(path);
}

export function localeRoute(pathname: string, coverage: Coverage = COVERAGE): LocaleRoute {
  if (isNonPagePath(pathname)) return { kind: "file" };
  if (underPrefix(pathname, `/${DEFAULT_LOCALE}`)) return { kind: "redirect", to: pathname.slice(DEFAULT_LOCALE.length + 1) || "/" };
  const locale = PREFIXED_LOCALES.find((segment) => underPrefix(pathname, `/${segment}`));
  if (!locale) return { kind: "page", locale: DEFAULT_LOCALE, path: pathname };
  const path = pathname.slice(locale.length + 1) || "/";
  return isCovered(locale, path, coverage) ? { kind: "page", locale, path } : { kind: "missing", locale };
}

/**
 * The locale tree a 404 rewrite targets: the request's, once that locale is prerendered (has any translated page), else
 * English. The target matches no route, so the page shown is still the English top-level 404 for now (src/proxy.ts).
 */
export function notFoundLocale(locale: Locale, coverage: Coverage = COVERAGE): Locale {
  return prerenderedLocales(coverage).includes(locale) ? locale : DEFAULT_LOCALE;
}

/**
 * Locale-free public path (query allowed) → that page's public URL in `locale`: `/learn` stays `/learn` in English and
 * is `/zh-hans/learn` in Chinese; `/` is `/zh-hans`.
 */
export function localizedPath(path: string, locale: Locale): string {
  if (locale === DEFAULT_LOCALE) return path;
  const [pathname, ...query] = path.split("?");
  const search = query.length ? `?${query.join("?")}` : "";
  return `/${locale}${pathname === "/" ? "" : pathname}${search}`;
}

/**
 * Public, locale-free page path → the internal `[locale]` route path. `/pools` is the pools list page, served by
 * `/app/rwa-pairs` (this was a `next.config.ts` beforeFiles rewrite, which runs after the proxy and would no longer
 * see `/pools` once the proxy has added the locale).
 */
export function localeInternalPath(locale: Locale, path: string): string {
  const target = path === "/pools" ? "/app/rwa-pairs" : path;
  return target === "/" ? `/${locale}` : `/${locale}${target}`;
}

/**
 * Internal route path → the public page path it serves, the inverse of `localeInternalPath`'s `/pools` rewrite:
 * `/app/rwa-pairs` is the `/pools` list. Server prerender sees the internal path, the browser the public one; page
 * checks (nav pill, language switch, coverage) must agree on `/pools` in both.
 */
export function publicPagePath(path: string): string {
  return path === "/app/rwa-pairs" ? "/pools" : path;
}

/**
 * Internal or prefixed path → the locale-free path components compare against (`/en/learn` → `/learn`,
 * `/zh-hans/learn` → `/learn`, `/en` → `/`). For "which page is this" checks (active nav item, docs section).
 */
export function stripLocale(pathname: string): string {
  const segment = pathname.split("/")[1] ?? "";
  if (!LOCALE_SEGMENTS.includes(segment)) return pathname;
  return pathname.slice(segment.length + 1) || "/";
}

/**
 * Internal path → the public URL path: drops only the internal default-locale segment the proxy adds (`/en/learn` →
 * `/learn`) and keeps a real prefix (`/zh-hans/learn` stays). This is what analytics reports as `$pathname`.
 */
export function stripDefaultLocale(pathname: string): string {
  return underPrefix(pathname, `/${DEFAULT_LOCALE}`) ? pathname.slice(DEFAULT_LOCALE.length + 1) || "/" : pathname;
}

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { FLAG_OFF_NOT_FOUND_PATH, isFlaggedOffPage } from "@/lib/flagged-pages";
import { appSubdomainRewritePath, isAppSubdomainHost, trailingSlashRedirectPath } from "@/lib/app-host";
import { unifiedAppRedirect } from "@/lib/unified-pools/deep-link";
import { REGION_NOTICE_COOKIE, REGION_NOTICE_COOKIE_MAX_AGE, regionNoticeForCountry } from "@/lib/region-notice";
import { requestCountry } from "@/lib/request-origin/country";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { localeInternalPath, localeRoute, localizedPath, notFoundLocale } from "@/i18n/routing";
import { INDEXNOW_KEY_PATH } from "@/lib/indexnow";
import { isSitemapPath, plainVaryHeader } from "@/lib/sitemap-response";

/**
 * Next.js 16 Proxy (formerly middleware). Host-based App rewrite, plus the region-notice flag cookie
 * (notice only; it never blocks or redirects — see src/lib/region-notice.ts).
 *
 * On a future custom domain, `app.<domain>/<path>` → `/app/<path>`.
 * No effect on `*.vercel.app`.
 * `/api/*` and the PostHog relay (`/lumen/*`, see src/lib/analytics/relay.ts) are excluded by the
 * matcher and by `appSubdomainRewritePath`.
 *
 * To enable: attach apex + `app.` hostnames on the host (Vercel or Railway). See README.
 */
/** Crawler files: no locale rewrite, no region cookie. Strip Next.js RSC `Vary` values if they are already present. */
const CRAWLER_FILES = new Set(["/robots.txt", "/llms.txt", INDEXNOW_KEY_PATH]);

function isPlainCrawlerFile(pathname: string): boolean {
  return isSitemapPath(pathname) || CRAWLER_FILES.has(pathname);
}

function plainCrawlerResponse(request: NextRequest) {
  const response = NextResponse.next();
  response.headers.set("Vary", plainVaryHeader(request.headers.get("vary")));
  return response;
}

export function proxy(request: NextRequest) {
  // `skipTrailingSlashRedirect` (for the PostHog relay) disables Next's built-in redirect; keep it for pages.
  const slashless = trailingSlashRedirectPath(request.nextUrl.pathname);
  if (slashless) {
    // Build a plain URL: a cloned nextUrl re-adds the trailing slash it was parsed with.
    const url = new URL(`${slashless}${request.nextUrl.search}`, request.url);
    return NextResponse.redirect(url, 308);
  }

  if (isPlainCrawlerFile(request.nextUrl.pathname)) {
    return plainCrawlerResponse(request);
  }

  // Locale step (src/i18n/routing.ts): pages live under `[locale]`; English is served unprefixed.
  const route = localeRoute(request.nextUrl.pathname);
  if (route.kind === "redirect") {
    return NextResponse.redirect(new URL(`${route.to}${request.nextUrl.search}`, request.url), 308);
  }
  // Missing routes are rewritten to a path no page matches (under the request's locale once it is prerendered, else
  // English) for a real 404 status. Today every such miss, `/zh-hans/*` included, renders the English top-level
  // `app/not-found.tsx` (lang="en"): an unmatched route never reaches `[locale]/not-found.tsx`. The zh 404 copy is a
  // follow-up.
  if (route.kind === "missing") {
    return withRegionNotice(request, rewriteTo(request, localeInternalPath(notFoundLocale(route.locale), FLAG_OFF_NOT_FOUND_PATH)));
  }

  // Every later step reads the locale-free path, so no existing rule changes meaning under `/zh-hans`.
  const path = route.kind === "page" ? route.path : request.nextUrl.pathname;
  const locale = route.kind === "page" ? route.locale : DEFAULT_LOCALE;
  const host = request.headers.get("host");
  const rewritePath = isAppSubdomainHost(host) ? appSubdomainRewritePath(path) : null;
  if (isFlaggedOffPage(rewritePath ?? path)) {
    // Real 404 status for flag-off pages (a dynamic page's notFound() streams as 200 under the root Suspense).
    return withRegionNotice(request, rewriteTo(request, localeInternalPath(notFoundLocale(locale), FLAG_OFF_NOT_FOUND_PATH)));
  }
  // `/app/rhc` and old `/app?openPool=` links → the pools page (flag-off pages above stay 404). A real 307, kept in
  // the request's locale.
  const moved = unifiedAppRedirect(rewritePath ?? path, request.nextUrl.search);
  if (moved) return withRegionNotice(request, NextResponse.redirect(new URL(localizedPath(moved, locale), request.url), 307));
  if (route.kind === "page") {
    return withRegionNotice(request, rewriteTo(request, localeInternalPath(locale, rewritePath ?? path)));
  }
  if (!rewritePath) {
    return withRegionNotice(request, NextResponse.next());
  }
  return withRegionNotice(request, rewriteTo(request, rewritePath));
}

function rewriteTo(request: NextRequest, pathname: string) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  return NextResponse.rewrite(url);
}

/**
 * Sets (or clears) the readable notice flag from the edge's geo signal (`requestCountry`). Never changes status or
 * path. Unknown country (no trusted geo header): the cookie is left exactly as the browser sent it.
 */
function withRegionNotice(request: NextRequest, response: NextResponse) {
  const show = regionNoticeForCountry(requestCountry(request.headers)?.country);
  const hasFlag = request.cookies.get(REGION_NOTICE_COOKIE)?.value === "1";
  if (show && !hasFlag) {
    response.cookies.set(REGION_NOTICE_COOKIE, "1", {
      path: "/", maxAge: REGION_NOTICE_COOKIE_MAX_AGE, sameSite: "lax", secure: request.nextUrl.protocol === "https:",
    });
  } else if (show === false && hasFlag) {
    response.cookies.delete(REGION_NOTICE_COOKIE);
  }
  return response;
}

export const config = {
  matcher: [
    // `api` / `lumen` are whole segments: a prefix match would also skip pages such as `/apix`, which then never get
    // the locale rewrite and would fall through to a bare 404.
    "/((?!api(?:/|$)|lumen(?:/|$)|_next/static|_next/image|favicon.ico|favicon.svg|.*\\.png$|.*\\.ico$|.*\\.svg$|.*\\.txt$).*)",
    "/sitemap.xml",
    "/sitemap-index.xml",
    "/sitemap-0.xml",
    "/robots.txt",
    "/llms.txt",
  ],
};

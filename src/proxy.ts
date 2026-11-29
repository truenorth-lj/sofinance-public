import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { FLAG_OFF_NOT_FOUND_PATH, isFlaggedOffPage } from "@/lib/flagged-pages";
import { appSubdomainRewritePath, isAppSubdomainHost, trailingSlashRedirectPath } from "@/lib/app-host";
import { unifiedAppRedirect } from "@/lib/unified-pools/deep-link";
import { REGION_NOTICE_COOKIE, REGION_NOTICE_COOKIE_MAX_AGE, regionNoticeForCountry } from "@/lib/region-notice";
import { requestCountry } from "@/lib/request-origin/country";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { localeInternalPath, localeRoute } from "@/i18n/routing";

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
export function proxy(request: NextRequest) {
  // `skipTrailingSlashRedirect` (for the PostHog relay) disables Next's built-in redirect; keep it for pages.
  const slashless = trailingSlashRedirectPath(request.nextUrl.pathname);
  if (slashless) {
    // Build a plain URL: a cloned nextUrl re-adds the trailing slash it was parsed with.
    const url = new URL(`${slashless}${request.nextUrl.search}`, request.url);
    return NextResponse.redirect(url, 308);
  }

  // Locale step (src/i18n/routing.ts): pages live under `[locale]`; English is served unprefixed.
  const route = localeRoute(request.nextUrl.pathname);
  if (route.kind === "redirect") {
    return NextResponse.redirect(new URL(`${route.to}${request.nextUrl.search}`, request.url), 308);
  }
  // Missing routes are rewritten inside the English tree so the 404 renders through the normal root layout.
  if (route.kind === "missing") return withRegionNotice(request, rewriteTo(request, localeInternalPath(DEFAULT_LOCALE, FLAG_OFF_NOT_FOUND_PATH)));

  const host = request.headers.get("host");
  const rewritePath = isAppSubdomainHost(host) ? appSubdomainRewritePath(request.nextUrl.pathname) : null;
  if (isFlaggedOffPage(rewritePath ?? request.nextUrl.pathname)) {
    // Real 404 status for flag-off pages (a dynamic page's notFound() streams as 200 under the root Suspense).
    return withRegionNotice(request, rewriteTo(request, localeInternalPath(DEFAULT_LOCALE, FLAG_OFF_NOT_FOUND_PATH)));
  }
  // `/app/rhc` and old `/app?openPool=` links → the pools page (flag-off pages above stay 404). A real 307.
  const moved = unifiedAppRedirect(rewritePath ?? request.nextUrl.pathname, request.nextUrl.search);
  if (moved) return withRegionNotice(request, NextResponse.redirect(new URL(moved, request.url), 307));
  if (route.kind === "page") {
    return withRegionNotice(request, rewriteTo(request, localeInternalPath(route.locale, rewritePath ?? route.path)));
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
    "/((?!api(?:/|$)|lumen(?:/|$)|_next/static|_next/image|favicon.ico|favicon.svg|sitemap.xml|robots.txt|llms.txt|.*\\.png$|.*\\.ico$|.*\\.svg$).*)",
  ],
};

import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";
import { applyRouteFromEvent } from "./route";
import { resolveSentryDsn, sentryTracesSampleRate } from "./runtime";
import { minimalSentryEvent, scrubBreadcrumb, scrubRouteTag, scrubSentryEvent } from "./scrub";

export const LAST_RESORT_SENTRY_MESSAGE = "Application error";

function prepareSentryEvent<T extends ErrorEvent>(event: T): T {
  applyRouteFromEvent(event);
  return scrubSentryEvent(event);
}

function lastResortSentryEvent(event: ErrorEvent): ErrorEvent {
  let route: string | undefined;
  try {
    route = scrubRouteTag(event.tags);
  } catch {
    route = undefined;
  }
  return {
    message: LAST_RESORT_SENTRY_MESSAGE,
    tags: route ? { route } : {},
  } as ErrorEvent;
}

/** Environmental: the document blocked Web Storage. Not a product bug; common in headless probes and cookie-blocking. */
export function isStorageSecurityError(event: ErrorEvent): boolean {
  try {
    const pieces: string[] = [];
    try {
      if (typeof event.message === "string") pieces.push(event.message);
    } catch { /* event.message may be an instrumented getter */ }
    let values: Array<{ type?: string; value?: string }> = [];
    try {
      values = event.exception?.values ?? [];
    } catch {
      return false;
    }
    for (const value of values) {
      try {
        if (value.type) pieces.push(value.type);
      } catch { /* ignore */ }
      try {
        if (value.value) pieces.push(value.value);
      } catch { /* tests (and some SDKs) expose throwing exception values */ }
    }
    const text = pieces.join(" ");
    if (!/SecurityError/i.test(text)) return false;
    // Only when the message names Web Storage. Generic Firefox/Safari "The operation is insecure" is not storage-specific.
    return /localStorage|sessionStorage/i.test(text);
  } catch {
    return false;
  }
}

function safeBeforeSend(event: ErrorEvent): ErrorEvent | null {
  if (isStorageSecurityError(event)) return null;
  try {
    return prepareSentryEvent(event);
  } catch {
    try {
      return minimalSentryEvent(event);
    } catch {
      return lastResortSentryEvent(event);
    }
  }
}

function safeBeforeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  try {
    return scrubBreadcrumb(breadcrumb);
  } catch {
    return null;
  }
}

/** Shared Sentry.init options for client, server, and edge. No session replay. */
export function sentryInitOptions() {
  const dsn = resolveSentryDsn();
  return {
    dsn,
    enabled: Boolean(dsn),
    sendDefaultPii: false,
    tracesSampleRate: sentryTracesSampleRate(),
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpBodies: [] as [],
      httpHeaders: {
        request: {
          deny: [
            "authorization",
            "cookie",
            "set-cookie",
            "proxy-authorization",
            "x-api-key",
            "x-cron-secret",
            "x-forwarded-for",
            "x-real-ip",
            "cf-connecting-ip",
            "forwarded",
            "x-vercel-protection-bypass",
          ],
        },
      },
    },
    beforeSend(event: ErrorEvent) {
      return safeBeforeSend(event);
    },
    beforeBreadcrumb(breadcrumb: Breadcrumb) {
      return safeBeforeBreadcrumb(breadcrumb);
    },
  };
}

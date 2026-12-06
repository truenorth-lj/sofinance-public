import type { ErrorEvent } from "@sentry/nextjs";

/**
 * Narrow, named filters for browser errors that are not about our code. Each predicate matches one known shape and
 * never throws: an event we cannot read is kept, so a filter bug can only over-report, never hide an error.
 */

const UNHANDLED_REJECTION_MECHANISM = "auto.browser.global_handlers.onunhandledrejection";

/** Message pieces of an event (message, exception types and values). A throwing getter yields what was read so far. */
function eventText(event: ErrorEvent): string {
  const pieces: string[] = [];
  try {
    if (typeof event.message === "string") pieces.push(event.message);
  } catch { /* event.message may be an instrumented getter */ }
  let values: Array<{ type?: string; value?: string }> = [];
  try {
    values = event.exception?.values ?? [];
  } catch {
    return pieces.join(" ");
  }
  for (const value of values) {
    try {
      if (value.type) pieces.push(value.type);
    } catch { /* ignore */ }
    try {
      if (value.value) pieces.push(value.value);
    } catch { /* tests (and some SDKs) expose throwing exception values */ }
  }
  return pieces.join(" ");
}

function isUnhandledRejection(event: ErrorEvent): boolean {
  try {
    return (event.exception?.values ?? []).some((value) => value.mechanism?.type === UNHANDLED_REJECTION_MECHANISM);
  } catch {
    return false;
  }
}

/** Environmental: the document blocked Web Storage. Not a product bug; common in headless probes and cookie-blocking. */
export function isStorageSecurityError(event: ErrorEvent): boolean {
  try {
    const text = eventText(event);
    if (!/SecurityError/i.test(text)) return false;
    // Only when the message names Web Storage. Generic Firefox/Safari "The operation is insecure" is not storage-specific.
    return /localStorage|sessionStorage/i.test(text);
  } catch {
    return false;
  }
}

/**
 * A browser extension's injected script rejects a promise with a plain object, e.g. "Object Not Found Matching Id:2,
 * MethodName:update, ParamCount:4". There is no stack and nothing of ours in the breadcrumbs. Matches that exact
 * wording on an unhandled rejection only.
 */
const INJECTED_SCRIPT_REJECTION =
  /^Non-Error promise rejection captured with value: Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+$/;

export function isInjectedScriptRejection(event: ErrorEvent): boolean {
  try {
    if (!isUnhandledRejection(event)) return false;
    return (event.exception?.values ?? []).some((value) => INJECTED_SCRIPT_REJECTION.test(value.value ?? ""));
  } catch {
    return false;
  }
}

/**
 * A `<link>` or `<script>` in the document failed to load (flaky mobile network, blocked asset) and the browser
 * rejected a promise with the bare `error` Event. The SDK serializes its target as "[HTMLElement: head > link]".
 * Other Event rejections (e.g. from a WebSocket or XHR) are kept.
 */
const RESOURCE_LOAD_EVENT = /^Event `Event` \(type=error\) captured as promise rejection/;
const RESOURCE_TARGET = /^\[HTMLElement: (?:[a-z]+ > )*(?:link|script)\]$/;

export function isResourceLoadRejection(event: ErrorEvent): boolean {
  try {
    if (!isUnhandledRejection(event)) return false;
    if (!(event.exception?.values ?? []).some((value) => RESOURCE_LOAD_EVENT.test(value.value ?? ""))) return false;
    const serialized = (event.extra as { __serialized__?: { target?: unknown } } | undefined)?.__serialized__;
    return typeof serialized?.target === "string" && RESOURCE_TARGET.test(serialized.target);
  } catch {
    return false;
  }
}

/** True for events that must not be reported. */
export function isIgnoredNoise(event: ErrorEvent): boolean {
  return isStorageSecurityError(event) || isInjectedScriptRejection(event) || isResourceLoadRejection(event);
}

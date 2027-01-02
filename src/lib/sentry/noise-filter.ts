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

type StackFrameLike = { filename?: unknown; abs_path?: unknown; module?: unknown };

function eventFrames(event: ErrorEvent): StackFrameLike[] {
  const frames: StackFrameLike[] = [];
  try {
    for (const value of event.exception?.values ?? []) {
      try {
        const stack = value.stacktrace?.frames;
        if (Array.isArray(stack)) frames.push(...stack);
      } catch { /* ignore unreadable frames */ }
    }
  } catch { /* ignore unreadable exception */ }
  return frames;
}

function framePath(frame: StackFrameLike): string {
  try {
    return [frame.filename, frame.abs_path, frame.module].filter((part) => typeof part === "string").join(" ");
  } catch {
    return "";
  }
}

function eventUrl(event: ErrorEvent): string {
  const pieces: string[] = [];
  try {
    if (typeof event.transaction === "string") pieces.push(event.transaction);
  } catch { /* ignore */ }
  try {
    if (typeof event.request?.url === "string") pieces.push(event.request.url);
  } catch { /* ignore */ }
  try {
    const route = event.tags && typeof event.tags === "object" ? (event.tags as { route?: unknown }).route : undefined;
    if (typeof route === "string") pieces.push(route);
  } catch { /* ignore */ }
  return pieces.join(" ");
}

function serializedCode(event: ErrorEvent): unknown {
  try {
    const extra = event.extra as { __serialized__?: { code?: unknown } } | undefined;
    return extra?.__serialized__?.code;
  } catch {
    return undefined;
  }
}

/**
 * Injected wallet extensions reject with EIP-1193 disconnects (`provider is disconnected`, code 4900).
 * Those are the extension losing the chain, not an app bug (SOFINANCE-PUBLIC-20 / 21). A generic
 * "Wallet disconnected" from our own UI, or a 4900 without disconnect wording, is kept.
 */
const PROVIDER_DISCONNECTED = /provider is disconnected/i;
const EIP1193_DISCONNECTED = /(?:disconnected from all chains|provider is disconnected)/i;

export function isWalletExtensionDisconnect(event: ErrorEvent): boolean {
  try {
    const text = eventText(event);
    if (PROVIDER_DISCONNECTED.test(text)) return true;
    const code = serializedCode(event);
    if (code === 4900 || code === "4900") return EIP1193_DISCONNECTED.test(text) || /"code"\s*:\s*4900/.test(text);
    return /\b4900\b/.test(text) && EIP1193_DISCONNECTED.test(text);
  } catch {
    return false;
  }
}

/**
 * `csSpoofGeoMain.bundle.js` is a browser extension, not our bundle (SOFINANCE-PUBLIC-26 / 27).
 * Match only when a stack frame names that file.
 */
const SPOOF_GEO_EXTENSION = /(?:^|[\\/])csSpoofGeoMain\.bundle\.js(?:$|[?#])/i;

export function isSpoofGeoExtensionError(event: ErrorEvent): boolean {
  try {
    return eventFrames(event).some((frame) => SPOOF_GEO_EXTENSION.test(framePath(frame)));
  } catch {
    return false;
  }
}

/**
 * Scanners POST forged Next.js Server Action ids at unmatched paths. Next answers as `/_not-found`
 * and throws "Failed to find Server Action" (SOFINANCE-PUBLIC-23). The same error on a real app
 * route is kept: that can be a deploy-skew bug we still want to see.
 */
const SERVER_ACTION_PROBE = /Failed to find Server Action|Invalid Server Actions? request/i;
const NOT_FOUND_ROUTE = /(?:^|[\s/])_not-found(?:$|[/?\s])/;

export function isNotFoundServerActionProbe(event: ErrorEvent): boolean {
  try {
    if (!SERVER_ACTION_PROBE.test(eventText(event))) return false;
    return NOT_FOUND_ROUTE.test(eventUrl(event));
  } catch {
    return false;
  }
}

/**
 * Scanners request RSC payloads on unmatched paths. Next answers `/_not-found` as `text/plain`, and the
 * client throws "Expected RSC response, got text/plain". The same error on a real app route is kept:
 * that can be a deploy-skew or proxy bug we still want to see.
 */
const RSC_TEXT_PLAIN = /Expected RSC response, got text\/plain/;

export function isNotFoundRscTextPlain(event: ErrorEvent): boolean {
  try {
    if (!RSC_TEXT_PLAIN.test(eventText(event))) return false;
    return NOT_FOUND_ROUTE.test(eventUrl(event));
  } catch {
    return false;
  }
}

/** True for events that must not be reported. */
export function isIgnoredNoise(event: ErrorEvent): boolean {
  return isStorageSecurityError(event)
    || isInjectedScriptRejection(event)
    || isResourceLoadRejection(event)
    || isWalletExtensionDisconnect(event)
    || isSpoofGeoExtensionError(event)
    || isNotFoundServerActionProbe(event)
    || isNotFoundRscTextPlain(event);
}

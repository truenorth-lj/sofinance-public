import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import {
  isIgnoredNoise,
  isInjectedScriptRejection,
  isNotFoundRscTextPlain,
  isNotFoundServerActionProbe,
  isResourceLoadRejection,
  isSpoofGeoExtensionError,
  isStorageSecurityError,
  isWalletExtensionDisconnect,
} from "./noise-filter";

const REJECTION = "auto.browser.global_handlers.onunhandledrejection";

function rejection(value: string, extra?: unknown, mechanism = REJECTION): ErrorEvent {
  return {
    type: undefined,
    exception: { values: [{ type: "UnhandledRejection", value, mechanism: { type: mechanism, handled: false } }] },
    ...(extra === undefined ? {} : { extra }),
  } as unknown as ErrorEvent;
}

const INJECTED = "Non-Error promise rejection captured with value: Object Not Found Matching Id:2, MethodName:update, ParamCount:4";
const EVENT_REJECTION = "Event `Event` (type=error) captured as promise rejection";

describe("isInjectedScriptRejection (SOFINANCE-PUBLIC-1H)", () => {
  it("matches the extension's 'Object Not Found Matching Id' rejection", () => {
    expect(isInjectedScriptRejection(rejection(INJECTED))).toBe(true);
    expect(isInjectedScriptRejection(rejection(INJECTED.replace("Id:2", "Id:17").replace("update", "get")))).toBe(true);
  });

  it("keeps other non-Error rejections", () => {
    expect(isInjectedScriptRejection(rejection("Non-Error promise rejection captured with value: Object Not Found"))).toBe(false);
    expect(isInjectedScriptRejection(rejection("Non-Error promise rejection captured with value: {\"code\":4001}"))).toBe(false);
  });

  it("only applies to unhandled rejections, not a handled capture with the same text", () => {
    expect(isInjectedScriptRejection(rejection(INJECTED, undefined, "generic"))).toBe(false);
  });
});

describe("isResourceLoadRejection (SOFINANCE-PUBLIC-1G)", () => {
  it("matches an error Event whose target is a <link> or <script> in the document", () => {
    for (const target of ["[HTMLElement: head > link]", "[HTMLElement: head > script]", "[HTMLElement: script]"]) {
      expect(isResourceLoadRejection(rejection(EVENT_REJECTION, { __serialized__: { type: "error", target } }))).toBe(true);
    }
  });

  it("keeps Event rejections from other targets or without a serialized target", () => {
    expect(isResourceLoadRejection(rejection(EVENT_REJECTION, { __serialized__: { type: "error", target: "[object WebSocket]" } }))).toBe(false);
    expect(isResourceLoadRejection(rejection(EVENT_REJECTION, { __serialized__: { type: "error", target: "[HTMLElement: body > img]" } }))).toBe(false);
    expect(isResourceLoadRejection(rejection(EVENT_REJECTION))).toBe(false);
  });

  it("never throws on a hostile event", () => {
    const hostile = { get exception(): never { throw new Error("boom"); } } as unknown as ErrorEvent;
    expect(isResourceLoadRejection(hostile)).toBe(false);
    expect(isInjectedScriptRejection(hostile)).toBe(false);
    expect(isWalletExtensionDisconnect(hostile)).toBe(false);
    expect(isSpoofGeoExtensionError(hostile)).toBe(false);
    expect(isNotFoundServerActionProbe(hostile)).toBe(false);
    expect(isNotFoundRscTextPlain(hostile)).toBe(false);
    expect(isIgnoredNoise(hostile)).toBe(false);
  });
});

describe("isStorageSecurityError", () => {
  it("matches only SecurityErrors that name Web Storage", () => {
    const storage = { exception: { values: [{ type: "SecurityError", value: "Failed to read the 'localStorage' property from 'Window'" }] } };
    const insecure = { exception: { values: [{ type: "SecurityError", value: "The operation is insecure." }] } };
    expect(isStorageSecurityError(storage as unknown as ErrorEvent)).toBe(true);
    expect(isStorageSecurityError(insecure as unknown as ErrorEvent)).toBe(false);
  });
});

describe("isWalletExtensionDisconnect (SOFINANCE-PUBLIC-20 / 21)", () => {
  it("matches provider-disconnected messages and EIP-1193 code 4900", () => {
    expect(isWalletExtensionDisconnect({
      exception: { values: [{ type: "Error", value: "The Provider is disconnected from all chains." }] },
    } as unknown as ErrorEvent)).toBe(true);
    expect(isWalletExtensionDisconnect({
      exception: { values: [{ type: "UnhandledRejection", value: "provider is disconnected" }] },
    } as unknown as ErrorEvent)).toBe(true);
    expect(isWalletExtensionDisconnect({
      exception: { values: [{ type: "Error", value: "Disconnected from all chains" }] },
      extra: { __serialized__: { code: 4900, message: "Disconnected from all chains" } },
    } as unknown as ErrorEvent)).toBe(true);
  });

  it("keeps ordinary wallet and application errors", () => {
    expect(isWalletExtensionDisconnect({
      exception: { values: [{ type: "Error", value: "Wallet scan failed" }] },
    } as unknown as ErrorEvent)).toBe(false);
    expect(isWalletExtensionDisconnect({
      exception: { values: [{ type: "Error", value: "Wallet disconnected" }] },
    } as unknown as ErrorEvent)).toBe(false);
    expect(isWalletExtensionDisconnect({
      exception: { values: [{ type: "Error", value: "RPC returned 4900 accounts" }] },
    } as unknown as ErrorEvent)).toBe(false);
  });
});

describe("isSpoofGeoExtensionError (SOFINANCE-PUBLIC-26 / 27)", () => {
  it("matches only when a stack frame names csSpoofGeoMain.bundle.js", () => {
    expect(isSpoofGeoExtensionError({
      exception: { values: [{ type: "TypeError", value: "Cannot read properties of undefined",
        stacktrace: { frames: [{ filename: "chrome-extension://abcd/csSpoofGeoMain.bundle.js" }] } }] },
    } as unknown as ErrorEvent)).toBe(true);
    expect(isSpoofGeoExtensionError({
      exception: { values: [{ type: "Error", value: "boom",
        stacktrace: { frames: [{ abs_path: "moz-extension://xyz/csSpoofGeoMain.bundle.js" }] } }] },
    } as unknown as ErrorEvent)).toBe(true);
  });

  it("keeps the same message when the stack is ours", () => {
    expect(isSpoofGeoExtensionError({
      exception: { values: [{ type: "TypeError", value: "Cannot read properties of undefined",
        stacktrace: { frames: [{ filename: "app:///_next/static/chunks/app.js" }] } }] },
    } as unknown as ErrorEvent)).toBe(false);
    expect(isSpoofGeoExtensionError({
      message: "csSpoofGeoMain.bundle.js",
      exception: { values: [{ type: "TypeError", value: "x is not a function" }] },
    } as unknown as ErrorEvent)).toBe(false);
  });
});

describe("isNotFoundServerActionProbe (SOFINANCE-PUBLIC-23)", () => {
  it("matches a forged Server Action error on /_not-found", () => {
    expect(isNotFoundServerActionProbe({
      transaction: "POST /_not-found",
      request: { url: "https://sofinancelab.xyz/_not-found" },
      exception: { values: [{ type: "Error", value: "Failed to find Server Action. This request might be from an older or newer deployment." }] },
    } as unknown as ErrorEvent)).toBe(true);
    expect(isNotFoundServerActionProbe({
      tags: { route: "/_not-found" },
      exception: { values: [{ type: "Error", value: "Invalid Server Actions request." }] },
    } as unknown as ErrorEvent)).toBe(true);
  });

  it("keeps a Server Action miss on a real app route, and other /_not-found errors", () => {
    expect(isNotFoundServerActionProbe({
      transaction: "POST /app",
      request: { url: "https://sofinancelab.xyz/app" },
      exception: { values: [{ type: "Error", value: "Failed to find Server Action. This request might be from an older or newer deployment." }] },
    } as unknown as ErrorEvent)).toBe(false);
    expect(isNotFoundServerActionProbe({
      transaction: "GET /_not-found",
      exception: { values: [{ type: "Error", value: "Wallet scan failed" }] },
    } as unknown as ErrorEvent)).toBe(false);
  });
});

describe("isNotFoundRscTextPlain", () => {
  it("matches Expected RSC response, got text/plain only on /_not-found", () => {
    expect(isNotFoundRscTextPlain({
      transaction: "GET /_not-found",
      request: { url: "https://sofinancelab.xyz/_not-found" },
      exception: { values: [{ type: "Error", value: "Expected RSC response, got text/plain" }] },
    } as unknown as ErrorEvent)).toBe(true);
    expect(isNotFoundRscTextPlain({
      tags: { route: "/_not-found" },
      exception: { values: [{ type: "Error", value: "Expected RSC response, got text/plain" }] },
    } as unknown as ErrorEvent)).toBe(true);
  });

  it("keeps the same RSC error on a real app route, and other /_not-found errors", () => {
    expect(isNotFoundRscTextPlain({
      transaction: "GET /pools",
      request: { url: "https://sofinancelab.xyz/pools" },
      exception: { values: [{ type: "Error", value: "Expected RSC response, got text/plain" }] },
    } as unknown as ErrorEvent)).toBe(false);
    expect(isNotFoundRscTextPlain({
      transaction: "GET /_not-found",
      exception: { values: [{ type: "Error", value: "Expected RSC response, got text/html" }] },
    } as unknown as ErrorEvent)).toBe(false);
    expect(isNotFoundRscTextPlain({
      transaction: "GET /_not-found",
      exception: { values: [{ type: "Error", value: "Wallet scan failed" }] },
    } as unknown as ErrorEvent)).toBe(false);
  });
});

describe("isIgnoredNoise", () => {
  it("keeps an ordinary application error", () => {
    expect(isIgnoredNoise({ message: "Wallet scan failed", exception: { values: [{ type: "TypeError", value: "x is not a function" }] } } as unknown as ErrorEvent)).toBe(false);
  });

  it("drops the new extension and scanner shapes", () => {
    expect(isIgnoredNoise({
      exception: { values: [{ type: "Error", value: "The Provider is disconnected from all chains." }] },
    } as unknown as ErrorEvent)).toBe(true);
    expect(isIgnoredNoise({
      exception: { values: [{ type: "TypeError", value: "boom",
        stacktrace: { frames: [{ filename: "csSpoofGeoMain.bundle.js" }] } }] },
    } as unknown as ErrorEvent)).toBe(true);
    expect(isIgnoredNoise({
      transaction: "POST /_not-found",
      exception: { values: [{ type: "Error", value: "Failed to find Server Action \"abc\"." }] },
    } as unknown as ErrorEvent)).toBe(true);
    expect(isIgnoredNoise({
      transaction: "GET /_not-found",
      exception: { values: [{ type: "Error", value: "Expected RSC response, got text/plain" }] },
    } as unknown as ErrorEvent)).toBe(true);
  });
});


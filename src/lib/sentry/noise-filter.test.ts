import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { isIgnoredNoise, isInjectedScriptRejection, isResourceLoadRejection, isStorageSecurityError } from "./noise-filter";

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

describe("isIgnoredNoise", () => {
  it("keeps an ordinary application error", () => {
    expect(isIgnoredNoise({ message: "Wallet scan failed", exception: { values: [{ type: "TypeError", value: "x is not a function" }] } } as unknown as ErrorEvent)).toBe(false);
  });
});

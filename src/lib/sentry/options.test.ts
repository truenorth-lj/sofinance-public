import { afterEach, describe, expect, it, vi } from "vitest";
import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";
import { JUPITER_API_HOST } from "@sofinance/engine/jupiter/urls";
import { LAST_RESORT_SENTRY_MESSAGE, sentryInitOptions } from "./options";
import * as scrub from "./scrub";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function keptEvent(event: ErrorEvent | null): ErrorEvent {
  if (event === null) throw new Error("expected beforeSend to keep the event");
  return event;
}


describe("sentryInitOptions", () => {
  it("disables the SDK and replay when DSN is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    vi.stubEnv("SENTRY_DSN", "");
    const options = sentryInitOptions();
    expect(options.enabled).toBe(false);
    expect(options.dsn).toBeUndefined();
    expect(options.sendDefaultPii).toBe(false);
    expect(options.dataCollection.userInfo).toBe(false);
    expect(options.replaysSessionSampleRate).toBe(0);
    expect(options.replaysOnErrorSampleRate).toBe(0);
    expect(options.tracesSampleRate).toBe(0.1);
  });

  it("enables the SDK from SENTRY_DSN and scrubs events in beforeSend", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const options = sentryInitOptions();
    expect(options.enabled).toBe(true);
    expect(options.dsn).toBe("https://key@o1.ingest.us.sentry.io/1");
    const wallet = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
    const event = keptEvent(options.beforeSend({
      message: `failed for ${wallet}`,
      tags: { route: "/api/rwa-pairs" },
      request: {
        url: "https://sofinancelab.xyz/api/wallet?wallet=abc",
        headers: {
          "X-Vercel-Protection-Bypass": "bypass-secret",
          "X-Forwarded-For": "198.51.100.10",
        },
      },
      user: { ip_address: "198.51.100.10" },
    } as unknown as ErrorEvent));
    expect(event?.message).toContain("[redacted-address]");
    expect(event?.message).not.toContain(wallet);
    expect(event?.tags?.route).toBe("/api/wallet");
    expect(event?.user).toBeUndefined();
    expect(JSON.stringify(event)).not.toContain("bypass-secret");
    expect(JSON.stringify(event)).not.toContain("198.51.100.10");
  });

  it("returns a stripped event when beforeSend internals throw", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    vi.spyOn(scrub, "scrubSentryEvent").mockImplementation(() => {
      throw new Error("non-string replace");
    });
    const options = sentryInitOptions();
    const explodingHeaders = new Proxy({} as Record<string, unknown>, {
      ownKeys() {
        throw new Error("headers.ownKeys");
      },
      get() {
        throw new Error("headers.get");
      },
      getOwnPropertyDescriptor() {
        return { enumerable: true, configurable: true, value: undefined };
      },
    });
    const event = keptEvent(options.beforeSend({
      message: "Raydium CLMM pool account does not exist",
      exception: { values: [{ type: "Error", value: "Raydium CLMM pool account does not exist" }] },
      tags: { route: "/api/pool-range-apr", error_class: "Error" },
      request: {
        url: "https://sofinancelab.xyz/api/pool-range-apr?poolId=11111111111111111111111111111112",
        method: "GET",
        headers: explodingHeaders,
        env: { REMOTE_ADDR: "198.51.100.10" },
        query_string: "poolId=11111111111111111111111111111112",
        cookies: { session: "abc" },
      },
      user: { ip_address: "198.51.100.10" },
    } as unknown as ErrorEvent));

    expect(event).toBeTruthy();
    expect(event?.exception?.values?.[0]?.type).toBe("Error");
    expect(event?.exception?.values?.[0]?.value).toBe("Raydium CLMM pool account does not exist");
    expect(event?.tags?.route).toBe("/api/pool-range-apr");
    expect(event?.request?.headers).toBeUndefined();
    expect(event?.request?.env).toBeUndefined();
    expect(event?.request?.query_string).toBeUndefined();
    expect(event?.request?.cookies).toBeUndefined();
    expect(event?.user).toBeUndefined();
    expect(event?.request?.url).not.toContain("poolId=");
    expect(event?.request?.method).toBe("GET");
  });

  it("returns only a generic message and route when prepare and minimal both throw", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    vi.spyOn(scrub, "scrubSentryEvent").mockImplementation(() => {
      throw new Error("prepare boom");
    });
    vi.spyOn(scrub, "minimalSentryEvent").mockImplementation(() => {
      throw new Error("minimal boom");
    });
    const options = sentryInitOptions();
    const event = keptEvent(options.beforeSend({
      message: "Raydium CLMM pool account does not exist",
      exception: {
        values: [{ type: "Error", value: "leak https://mainnet.helius-rpc.com/example-key" }],
      },
      tags: { route: "/api/pool-range-apr" },
      user: { geo: { city: "San Francisco" }, ip_address: "198.51.100.10" },
    } as unknown as ErrorEvent));

    expect(event).toBeTruthy();
    expect(event?.message).toBe(LAST_RESORT_SENTRY_MESSAGE);
    expect(event?.tags).toEqual({ route: "/api/pool-range-apr" });
    expect(event?.exception).toBeUndefined();
    expect(event?.user).toBeUndefined();
    expect(event?.request).toBeUndefined();
    expect(JSON.stringify(event)).not.toContain("helius");
    expect(JSON.stringify(event)).not.toContain("Raydium");
    expect(JSON.stringify(event)).not.toContain("San Francisco");
  });

  it("scrubs HTTP breadcrumbs at capture time via beforeBreadcrumb", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const options = sentryInitOptions();
    const crumb = options.beforeBreadcrumb({
      category: "http",
      message: "POST https://mainnet.helius-rpc.com/example-key",
      data: {
        url: "https://mainnet.helius-rpc.com/example-key",
        method: "POST",
        "url.query": "api-key=secret123",
      },
    } as Breadcrumb);

    expect(crumb).toBeTruthy();
    expect(crumb?.message).toContain("[redacted-url]");
    expect(crumb?.data?.url).toBe("[redacted-url]");
    expect(JSON.stringify(crumb)).not.toContain("helius");
    expect(JSON.stringify(crumb)).not.toContain("secret123");
  });
});

describe("beforeSend route tag isolation", () => {
  const marker = "R6_LABELLED_SECRET_9";
  const sources = [
    { name: "request", fields: { request: { url: "https://local.invalid/api/request?token=hidden" }, transaction: "POST /api/transaction" }, route: "/api/request" },
    { name: "transaction", fields: { transaction: "POST /api/transaction?token=hidden" }, route: "/api/transaction" },
    { name: "existing tag", fields: {}, route: "/api/existing" },
  ];
  const keys = ["api-key", "%61pi-key", "%FF%61pi-key", "%25252561pi-key"];

  describe.each(sources)("$name", ({ fields, route }) => {
    it.each(keys.flatMap((key) => [false, true].map((throws) => ({ key, throws }))))(
      "classifies $key before reading its accessor (throws=$throws)",
      ({ key, throws }) => {
        const getter = vi.fn(() => {
          if (throws) throw new Error("tag getter must not run");
          return marker;
        });
        const tags = Object.assign(Object.create(null), { route: "/api/existing", design: "retry", error_class: "TypeError" });
        Object.defineProperty(tags, key, { enumerable: true, get: getter });
        const before = Object.getOwnPropertyDescriptors(tags);
        const output = keptEvent(sentryInitOptions().beforeSend({ type: undefined, ...structuredClone(fields), tags, message: "provider failed" }));

        expect(getter).not.toHaveBeenCalled();
        expect(output.tags).toMatchObject({ route, design: "retry", error_class: "TypeError" });
        expect(output.tags?.[key === "api-key" || key === "%61pi-key" ? "api-key" : "[redacted-secret]"]).toBe("[redacted]");
        expect(Object.getPrototypeOf(output.tags)).toBeNull();
        // Compare identity as a boolean so the assertion library cannot inspect
        // the raw accessor-bearing object while suggesting equality matchers.
        expect(output.tags === tags).toBe(false);
        expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
        expect(JSON.stringify(output)).not.toContain(marker);
        expect(getter).not.toHaveBeenCalled();
      },
    );

    it("does not materialize ordinary tag accessors", () => {
      const getter = vi.fn(() => "do not materialize");
      const tags = { route: "/api/existing", design: "retry" };
      Object.defineProperty(tags, "safeGetter", { enumerable: true, get: getter });
      const output = keptEvent(sentryInitOptions().beforeSend({ type: undefined, ...structuredClone(fields), tags }));
      expect(getter).not.toHaveBeenCalled();
      expect(output.tags).toMatchObject({ route, design: "retry", safeGetter: "[unavailable]" });
    });

    it.each([false, true])("does not read an existing route accessor (throws=%s)", (throws) => {
      const getter = vi.fn(() => {
        if (throws) throw new Error("route getter must not run");
        return "/api/accessor";
      });
      const tags = { design: "retry" };
      Object.defineProperty(tags, "route", { enumerable: true, get: getter });
      const before = Object.getOwnPropertyDescriptors(tags);
      const output = keptEvent(sentryInitOptions().beforeSend({ type: undefined, ...structuredClone(fields), tags }));
      expect(getter).not.toHaveBeenCalled();
      expect(output.tags?.route).toBe(route === "/api/existing" ? "[unavailable]" : route);
      expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
    });
  });

  it("keeps inferred route precedence within the bounded tag copy", () => {
    const getter = vi.fn(() => marker);
    const tags: Record<string, string> = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`design${i}`, "retry"]));
    Object.defineProperty(tags, "%61pi-key", { enumerable: true, get: getter });
    tags.route = "/api/existing";
    const before = Object.getOwnPropertyDescriptors(tags);
    const output = keptEvent(sentryInitOptions().beforeSend({ type: undefined, tags, request: { url: "https://local.invalid/api/request" }, transaction: "POST /api/transaction" }));
    expect(output.tags?.route).toBe("/api/request");
    expect(output.tags?.design0).toBe("retry");
    expect(output.tags?.truncated).toBe(true);
    expect(Object.keys(output.tags!)).toHaveLength(51);
    expect(getter).not.toHaveBeenCalled();
    expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
  });

  it("handles absent routes and a tag enumeration failure without copying placeholder characters", () => {
    expect(keptEvent(sentryInitOptions().beforeSend({ type: undefined, message: "ordinary" })).tags).toBeUndefined();
    const tags = new Proxy({}, { ownKeys() { throw new Error("unavailable tags"); } });
    const output = keptEvent(sentryInitOptions().beforeSend({ type: undefined, tags, request: { url: "https://local.invalid/api/request" } }));
    expect(output.tags).toEqual({ route: "/api/request" });
  });

  describe.each(["minimal", "last resort"])("%s fallback", (fallback) => {
    it.each(["data", "accessor", "throwing accessor"])("isolates raw tags with a %s route", (kind) => {
      const secretGetter = vi.fn(() => { throw new Error("secret getter must not run"); });
      const routeGetter = vi.fn(() => {
        if (kind === "throwing accessor") throw new Error("route getter must not run");
        return `/api/test?api-key=${marker}`;
      });
      const tags = Object.create(null);
      Object.defineProperty(tags, "%61pi-key", { enumerable: true, get: secretGetter });
      Object.defineProperty(tags, "route", kind === "data"
        ? { enumerable: true, value: `/api/test?api-key=${marker}` }
        : { enumerable: true, get: routeGetter });
      const before = Object.getOwnPropertyDescriptors(tags);
      // A real primary failure before tag scrubbing, then optionally a real
      // minimal failure before tag handling. No scrubber mocks hide the path.
      const valueGetter = vi.fn(() => { throw new Error("exception value unavailable"); });
      const value = Object.defineProperty({ type: "Error" }, "value", { get: valueGetter });
      const event: ErrorEvent = { type: undefined, tags, exception: { values: [value] }, message: `Authorization: Bearer ${marker}`, contexts: { diagnostic: { design: "drop" } }, extra: { design: "drop" } };
      if (fallback === "last resort") Object.defineProperty(event, "user", { value: {}, writable: false });
      const output = keptEvent(sentryInitOptions().beforeSend(event));

      expect(valueGetter).toHaveBeenCalled();
      expect(secretGetter).not.toHaveBeenCalled();
      expect(routeGetter).not.toHaveBeenCalled();
      expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
      expect(output.tags).toEqual(kind === "data" ? { route: "/api/test?[redacted-secret]" } : {});
      expect(output.message).toBe(fallback === "minimal" ? "[redacted-secret]" : LAST_RESORT_SENTRY_MESSAGE);
      expect(output.contexts).toBeUndefined();
      expect(output.extra).toBeUndefined();
      expect(JSON.stringify(output)).not.toContain(marker);
    });
  });

  it.each(sources.slice(0, 2))("keeps the $name route through a real primary scrub failure", ({ fields, route }) => {
    const getter = vi.fn(() => { throw new Error("tag accessor must not run"); });
    const tags = { design: "retry" };
    Object.defineProperties(tags, {
      "%61pi-key": { enumerable: true, get: getter },
      route: { enumerable: true, get: getter },
    });
    const before = Object.getOwnPropertyDescriptors(tags);
    const value = Object.defineProperty({ type: "Error" }, "value", { get() { throw new Error("exception value unavailable"); } });
    const output = keptEvent(sentryInitOptions().beforeSend({ type: undefined, ...structuredClone(fields), tags, exception: { values: [value] }, contexts: { diagnostic: { design: "drop" } } }));
    expect(getter).not.toHaveBeenCalled();
    expect(output.tags).toEqual({ route });
    expect(output.contexts).toBeUndefined();
    expect(output.exception).toBeUndefined();
    expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
  });

  it("keeps a safe existing route if request route inference throws", () => {
    const getter = vi.fn(() => { throw new Error("request URL unavailable"); });
    const tags = { route: "/api/existing", design: "retry" };
    const request = Object.defineProperty({}, "url", { get: getter });
    const output = keptEvent(sentryInitOptions().beforeSend({ type: undefined, request, tags, message: "ordinary", contexts: { diagnostic: { design: "drop" } } }));
    expect(getter).toHaveBeenCalled();
    expect(output.tags).toEqual({ route: "/api/existing" });
    expect(output.contexts).toBeUndefined();
    expect(tags).toEqual({ route: "/api/existing", design: "retry" });
  });
});

describe("beforeSend transaction, URL and route budget", () => {
  const marker = "R7_CREDENTIAL_9";
  const modes = ["primary", "minimal", "last resort"] as const;
  function send(event: ErrorEvent, mode: typeof modes[number]) {
    // Immutable breadcrumb data fails before request sanitation. The minimal
    // path must sanitize its own retained fields, not rely on partial progress.
    if (mode !== "primary") event.breadcrumbs = [Object.freeze({ data: { design: "retry" } })];
    if (mode === "last resort") Object.defineProperty(event, "user", { value: {}, writable: false });
    const output = keptEvent(sentryInitOptions().beforeSend(event));
    if (mode !== "primary") expect(output.breadcrumbs).toBeUndefined();
    if (mode === "last resort") expect(output.message).toBe(LAST_RESORT_SENTRY_MESSAGE);
    else expect(output.message).toBe("ordinary failure");
    expect(JSON.stringify(output)).not.toContain(marker);
    return output;
  }

  it.each(["minimal", "last resort"].flatMap((mode) => [false, true].map((credential) => ({ mode, credential }))))(
    "sanitizes transaction independently after inference fails: $mode, credential=$credential",
    ({ mode, credential }) => {
      const transaction = credential ? `POST /api/test?api-key=${marker}` : "POST /api/test";
      const event: ErrorEvent = { type: undefined, transaction, message: "ordinary failure", tags: { route: "/api/existing" },
        request: Object.defineProperty({}, "url", { get() { throw new Error("route inference unavailable"); } }),
      };
      if (mode === "last resort") Object.defineProperty(event, "user", { value: {}, writable: false });
      const output = keptEvent(sentryInitOptions().beforeSend(event));
      expect(JSON.stringify(output)).not.toContain(marker);
      expect(output.transaction).toBe(mode === "last resort" ? undefined
        : credential ? "POST /api/test?[redacted-secret]" : transaction);
      expect(output.tags?.route).toBe("/api/existing");
      expect(output.request).toBeUndefined();
      expect(output.message).toBe(mode === "last resort" ? LAST_RESORT_SENTRY_MESSAGE : "ordinary failure");
    },
  );

  describe.each(modes)("%s", (mode) => {
    it.each([false, true])("scrubs transaction with request precedence=%s", (withRequest) => {
      const output = send({ type: undefined, message: "ordinary failure",
        transaction: `POST /api/transaction?api-key=${marker}`,
        ...(withRequest ? { request: { url: "/api/request" } } : {}),
      }, mode);
      expect(output.tags?.route).toBe(withRequest ? "/api/request" : "/api/transaction");
      expect(output.transaction).toBe(mode === "last resort" ? undefined : "POST /api/transaction?[redacted-secret]");
    });

    it.each([
      `https://rpc.invalid/api/test?api-key=${marker}`,
      `https://rpc.invalid/api-key=${marker}`,
      `https://user:${marker}@rpc.invalid/api/test`,
      `/api/api-key=${marker}`,
      `/api/test#api-key=${marker}`,
      `/api/%61pi-key=${marker}`,
    ])("scrubs the entire output for request URL %s", (url) => {
      const output = send({ type: undefined, message: "ordinary failure", request: { url, method: "GET" } }, mode);
      if (mode === "last resort") expect(output.request).toBeUndefined();
      else {
        expect(output.request?.method).toBe("GET");
        expect(output.request?.url).toContain(url.startsWith("https:") ? "[redacted-url]" : "[redacted-secret]");
      }
    });

    it.each(["POST /api/test", "/api/test"])("preserves ordinary transaction %s", (transaction) => {
      const output = send({ type: undefined, message: "ordinary failure", transaction }, mode);
      expect(output.transaction).toBe(mode === "last resort" ? undefined : transaction);
      expect(output.tags?.route).toBe("/api/test");
    });

    it.each(["/api/test", "https://local.invalid/api/test"])("retains method and route for normal URL %s", (url) => {
      const output = send({ type: undefined, message: "ordinary failure", request: { url, method: "POST" } }, mode);
      expect(output.tags?.route).toBe("/api/test");
      if (mode !== "last resort") {
        expect(output.request?.method).toBe("POST");
        expect(output.request?.url).toBe(url.startsWith("https:") ? "[redacted-url]" : url);
      }
    });

    it.each(["request", "transaction"].flatMap((source) => [49, 50, 51, 70].flatMap((count) =>
      [false, true].map((encoded) => ({ source, count, encoded })),
    )))("reserves route: $source, $count numeric tags, encoded=$encoded", ({ source, count, encoded }) => {
      const getter = vi.fn(() => marker);
      const tags = Object.fromEntries(Array.from({ length: count }, (_, i) => [
        encoded ? [...String(i)].map((digit) => `%${digit.charCodeAt(0).toString(16)}`).join("") : String(i), "retry",
      ]));
      Object.defineProperties(tags, {
        route: { enumerable: true, get: getter },
        "%61pi-key": { enumerable: true, get: getter },
        ordinaryGetter: { enumerable: true, get: getter },
      });
      Object.freeze(tags);
      const before = Object.getOwnPropertyDescriptors(tags);
      const path = `/api/${source}/api-key=${marker}`;
      const output = send({ type: undefined, message: "ordinary failure", tags,
        ...(source === "request" ? { request: { url: path }, transaction: "POST /api/ignored" } : { transaction: `POST ${path}` }),
      }, mode);
      expect(output.tags?.route).toBe(`/api/${source}/[redacted-secret]`);
      expect(Object.keys(output.tags!)).toHaveLength(mode === "primary" ? 51 : 1);
      if (mode === "primary") {
        expect(output.tags?.truncated).toBe(true);
        expect(Object.getPrototypeOf(output.tags)).toBeNull();
      }
      expect(getter).not.toHaveBeenCalled();
      expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
    });
  });
});

describe("canonical route collision policy", () => {
  const marker = "COLLISION8_SECRET_9";
  const modes = ["primary", "minimal", "last", "early-minimal", "early-last"] as const;
  type Mode = typeof modes[number];
  function send(tags: Record<string, unknown>, mode: Mode, source = "existing") {
    const event: ErrorEvent = { type: undefined, message: "ordinary failure", tags: tags as ErrorEvent["tags"] };
    if (source !== "existing") event.transaction = "POST /api/transaction";
    if (source === "request") event.request = { url: "/api/request" };
    if (mode === "minimal" || mode === "last") event.breadcrumbs = [Object.freeze({ data: { design: "retry" } })];
    if (mode.startsWith("early")) {
      event.request = Object.defineProperty({}, "url", { get() { throw new Error("inference failed"); } });
    }
    if (mode.endsWith("last")) Object.defineProperty(event, "user", { value: {}, writable: false });
    const output = keptEvent(sentryInitOptions().beforeSend(event));
    expect(output.message).toBe(mode.endsWith("last") ? LAST_RESORT_SENTRY_MESSAGE : "ordinary failure");
    if (mode !== "primary") expect(output.breadcrumbs).toBeUndefined();
    expect(JSON.stringify(output)).not.toContain(marker);
    return output;
  }

  const collisions = ["%72oute", "%2572oute"].flatMap((alias) =>
    [false, true].flatMap((canonicalFirst) => [false, true].flatMap((accessor) =>
      ["existing", "transaction", "request"].flatMap((source) => [false, true].flatMap((encoded) =>
        [0, 48, 49, 50, 70].flatMap((count) => modes.slice(0, 3).map((mode) =>
          ({ alias, canonicalFirst, accessor, source, encoded, count, mode }))),
      )),
    )),
  );
  it.each(collisions)(
    "preserves canonical route: $source/$mode alias=$alias first=$canonicalFirst getter=$accessor width=$count encoded=$encoded",
    ({ alias, canonicalFirst, accessor, source, encoded, count, mode }) => {
      const getter = vi.fn(() => { throw new Error("raw getter must not run"); });
      const tags: Record<string, unknown> = Object.fromEntries(Array.from({ length: count }, (_, i) => [
        encoded ? [...String(i)].map((c) => `%${c.charCodeAt(0).toString(16)}`).join("") : String(i), "retry",
      ]));
      for (const key of canonicalFirst ? ["route", alias] : [alias, "route"]) {
        Object.defineProperty(tags, key, key === "route"
          ? { enumerable: true, value: `/api/existing?api-key=${marker}` }
          : accessor ? { enumerable: true, get: getter } : { enumerable: true, value: `/api/alias?token=${marker}` });
      }
      Object.freeze(tags);
      const before = Object.getOwnPropertyDescriptors(tags);
      const output = send(tags, mode, source);
      expect(output.tags?.route).toBe(source === "existing" ? "/api/existing?[redacted-secret]" : `/api/${source}`);
      expect(getter).not.toHaveBeenCalled();
      expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
      expect(Object.keys(output.tags!).length).toBeLessThanOrEqual(51);
      if (mode === "primary") {
        expect(Object.getPrototypeOf(output.tags)).toBeNull();
        expect(Object.keys(output.tags!).filter((key) => /^\d+$/.test(key))).toHaveLength(Math.min(count, 49));
        if (count >= 49) expect(output.tags?.truncated).toBe(true);
      } else expect(Object.keys(output.tags!)).toEqual(["route"]);
    },
  );

  it.each(["early-minimal", "early-last"] as const)("keeps raw own route when inference fails: %s", (mode) => {
    const getter = vi.fn(() => marker);
    const tags = Object.freeze(Object.defineProperties({}, {
      "%72oute": { enumerable: true, get: getter },
      "%2572oute": { enumerable: true, value: `/api/alias?token=${marker}` },
      route: { enumerable: true, value: `/api/existing?api-key=${marker}` },
    }));
    const before = Object.getOwnPropertyDescriptors(tags);
    const output = send(tags, mode, "request");
    expect(output.tags?.route).toBe("/api/existing?[redacted-secret]");
    expect(getter).not.toHaveBeenCalled();
    expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
  });

  it.each(modes)("does not replace a canonical accessor with alias data: %s", (mode) => {
    const getter = vi.fn(() => marker);
    const tags = Object.freeze(Object.defineProperties({ "%72oute": "/api/alias" }, {
      route: { enumerable: true, get: getter },
    }));
    const before = Object.getOwnPropertyDescriptors(tags);
    const output = send(tags, mode);
    expect(output.tags?.route).toBe(mode.startsWith("early") ? undefined : "[unavailable]");
    expect(getter).not.toHaveBeenCalled();
    expect(Object.getOwnPropertyDescriptors(tags)).toEqual(before);
  });

  it.each(["route", "%72oute", "%2572oute"])("keeps a sole route spelling %s", (key) => {
    const output = send({ [key]: `/api/sole?api-key=${marker}` }, "primary");
    expect(output.tags?.route).toBe("/api/sole?[redacted-secret]");
  });
});


describe("beforeSend drops Web Storage SecurityError", () => {
  it("drops a localStorage SecurityError (including HeadlessChrome probes)", () => {
    const event = sentryInitOptions().beforeSend({
      type: undefined,
      exception: {
        values: [{
          type: "SecurityError",
          value: "Failed to read the 'localStorage' property from 'Window': Access is denied for this document.",
        }],
      },
      tags: { browser: "HeadlessChrome 155.0.0", route: "/app/portfolio" },
      transaction: "/app/portfolio",
    } as unknown as ErrorEvent);
    expect(event).toBeNull();
  });

  it("keeps a non-storage SecurityError such as Firefox's generic 'The operation is insecure'", () => {
    const options = sentryInitOptions();
    const event = keptEvent(options.beforeSend({
      type: undefined,
      exception: {
        values: [{
          type: "SecurityError",
          value: "The operation is insecure.",
        }],
      },
    } as unknown as ErrorEvent));
    expect(event.exception?.values?.[0]?.type).toBe("SecurityError");
    expect(event.exception?.values?.[0]?.value).toBe("The operation is insecure.");
  });

  it("still reports an ordinary application error", () => {
    const options = sentryInitOptions();
    const event = keptEvent(options.beforeSend({
      type: undefined,
      message: "Wallet scan failed",
      exception: { values: [{ type: "TypeError", value: "Wallet scan failed" }] },
    } as unknown as ErrorEvent));
    expect(event).not.toBeNull();
    expect(event?.message).toBe("Wallet scan failed");
  });
});

describe("span volume and browser noise wiring", () => {
  it("ignores Next lifecycle spans and keeps the default 10% trace sample rate", () => {
    const options = sentryInitOptions();
    expect(options.tracesSampleRate).toBe(0.1);
    const matches = (name: string) => options.ignoreSpans.some((filter) => (filter instanceof RegExp ? filter : filter.name).test(name));
    expect(matches("prepare route module")).toBe(true);
    expect(matches("GET /_not-found")).toBe(true);
    expect(matches("executing api route (app) /api/mcp")).toBe(false);
  });

  it("drops an extension-injected rejection and a failed <link> load, keeps other non-Error rejections", () => {
    const options = sentryInitOptions();
    const rejection = (value: string, extra?: unknown) => ({
      type: undefined,
      exception: { values: [{ type: "UnhandledRejection", value,
        mechanism: { type: "auto.browser.global_handlers.onunhandledrejection", handled: false } }] },
      ...(extra === undefined ? {} : { extra }),
    }) as unknown as ErrorEvent;
    expect(options.beforeSend(rejection("Non-Error promise rejection captured with value: Object Not Found Matching Id:2, MethodName:update, ParamCount:4"))).toBeNull();
    expect(options.beforeSend(rejection("Event `Event` (type=error) captured as promise rejection",
      { __serialized__: { type: "error", target: "[HTMLElement: head > link]" } }))).toBeNull();
    expect(options.beforeSend(rejection("Non-Error promise rejection captured with value: {\"code\":1}"))).not.toBeNull();
  });

  it("drops Expected RSC response, got text/plain on /_not-found and keeps it on a real route", () => {
    const options = sentryInitOptions();
    expect(options.beforeSend({
      type: undefined,
      transaction: "GET /_not-found",
      request: { url: "https://sofinancelab.xyz/_not-found" },
      exception: { values: [{ type: "Error", value: "Expected RSC response, got text/plain" }] },
    } as unknown as ErrorEvent)).toBeNull();
    const kept = keptEvent(options.beforeSend({
      type: undefined,
      transaction: "GET /pools",
      request: { url: "https://sofinancelab.xyz/pools" },
      exception: { values: [{ type: "Error", value: "Expected RSC response, got text/plain" }] },
    } as unknown as ErrorEvent));
    expect(kept.exception?.values?.[0]?.value).toBe("Expected RSC response, got text/plain");
  });

  it("fingerprints upstream 429s by host and route without changing sample rates", () => {
    const options = sentryInitOptions();
    expect(options.tracesSampleRate).toBe(0.1);
    expect(options.replaysSessionSampleRate).toBe(0);
    expect(options.replaysOnErrorSampleRate).toBe(0);
    expect(options).not.toHaveProperty("sampleRate");
    const event = keptEvent(options.beforeSend({
      type: undefined,
      tags: { route: "/api/selected-quote", http_status: "429", upstream_host: JUPITER_API_HOST },
      exception: { values: [{ type: "JupiterHttpError", value: "Jupiter HTTP 429" }] },
    } as unknown as ErrorEvent));
    expect(event.fingerprint).toEqual(["upstream-429", JUPITER_API_HOST, "/api/selected-quote"]);
    const rpc = keptEvent(options.beforeSend({
      type: undefined,
      tags: { route: "/api/wallet", error_class: "RpcHttpError", http_status: "429", upstream_host: "private-node.rpc.internal" },
      extra: { detail: "RPC HTTP 429 https://user:secret@private-node.rpc.internal/v0/KEY" },
      exception: { values: [{ type: "RpcHttpError", value: "RPC HTTP 429 https://user:secret@private-node.rpc.internal/v0/KEY" }] },
    } as unknown as ErrorEvent));
    expect(rpc.tags?.upstream_host).toBe("solana-rpc");
    expect(rpc.fingerprint).toEqual(["upstream-429", "solana-rpc", "/api/wallet"]);
    expect(JSON.stringify(rpc)).not.toContain("private-node.rpc.internal");
    expect(JSON.stringify(rpc)).not.toContain("secret");
  });
});

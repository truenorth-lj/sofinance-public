import { inspect } from "node:util";
import { SendTransactionError } from "@solana/web3.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const captureApiRouteError = vi.hoisted(() => vi.fn());
vi.mock("./sentry/capture", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./sentry/capture")>();
  return { ...actual, captureApiRouteError };
});
import { apiError, selectedApiError } from "./api-response";
import { DexError } from "./dex/errors";
import { JupiterRelayMissingError } from "@sofinance/engine/jupiter/client";
import { JupiterHttpError } from "@sofinance/engine/jupiter/errors";
import { JupiterNoRouteError } from "@sofinance/engine/swap/jupiter";
import { SelectedNoRouteError } from "./selected-no-route";
import { AmountTooSmallError } from "./selected-amount-error";
import { CompoundSendError, CROSS_TICK_USER_MESSAGE } from "./public-error";

beforeEach(() => {
  captureApiRouteError.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const r2Secret = "R2_KEY_7";
const r2Url = `https://rpc.invalid/?api-key=${r2Secret}`;
const r2Credentials = [
  ["bare Bearer", `Bearer ${r2Secret}`],
  ["bare Basic", `Basic ${r2Secret}+TAIL==`],
  ...["access_token", "refresh_token", "client_secret", "JUPITER_API_KEY", "X-Auth-Token"].flatMap((key) => [
    [key, `${key}=${r2Secret}`], ["quoted " + key, JSON.stringify({ [key]: r2Secret })],
  ]),
  ["Authorization Bearer", `Authorization: Bearer ${r2Secret}`],
  ["Proxy Authorization Basic", `Proxy-Authorization: Basic ${r2Secret}+TAIL==`],
  ["quoted JSON", JSON.stringify({ "api-key": r2Secret })],
  ["quoted headers", JSON.stringify({ headers: { "x-api-key": r2Secret, authorization: `Bearer ${r2Secret}` } })],
  ["nested JSON", JSON.stringify({ error: JSON.stringify({ "api-key": r2Secret }) })],
  ["nested authorization", JSON.stringify({ error: JSON.stringify({ authorization: `Bearer ${r2Secret}` }) })],
  ["URL", r2Url],
  ["encoded URL", encodeURIComponent(r2Url)],
  ["double encoded URL", encodeURIComponent(encodeURIComponent(r2Url))],
  ["malformed percent prose", `progress 50% ${encodeURIComponent(r2Url)}`],
  ["encoded whitespace", `https://rpc.invalid/?api-key=prefix%20${r2Secret}`],
  ["encoded nested JSON", encodeURIComponent(JSON.stringify({ error: JSON.stringify({ "api-key": r2Secret }) }))],
];
const r2Locations = ["message", "stack", "cause", "CompoundSendError", "fallback", "transactionError", "logs", "cross-tick"];
it.each(r2Credentials.flatMap(([form, credential]) => r2Locations.map((location) => ({ form, credential: credential!, location }))))(
  "R2 $form via $location: actual console arguments and API response are safe", async ({ credential, location }) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    let error: Error = new Error("provider failed");
    let fallback = "Request failed";
    switch (location) {
      case "message": error = new Error(`provider failed ${credential}`); break;
      case "stack": error.stack = `Error: ${credential}\n    at run (/app/test.ts:1:2)`; break;
      case "cause": error.cause = new TypeError(credential); break;
      case "CompoundSendError": error = new CompoundSendError(new Error(`provider failed ${credential}`)); break;
      case "fallback": error = new Error(""); fallback = `Request failed ${credential}`; break;
      // Real errorText() serializes this object, adding another JSON escape layer.
      case "transactionError": Object.assign(error, { transactionError: { message: credential, code: "E_UPSTREAM" } }); break;
      case "logs": Object.assign(error, { logs: [`Program log: ${credential}`] }); break;
      case "cross-tick": error = new Error(`cross-tick depth; ${credential}`); break;
    }
    const response = apiError(error, fallback);
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body.sent).toBeUndefined();
    expect(body.error.length).toBeLessThanOrEqual(220);
    const errorLog = vi.spyOn(console, "error");
    expect(errorLog).toHaveBeenCalledOnce();
    const logged = inspect([...errorLog.mock.calls, ...info.mock.calls], { depth: null, customInspect: false });
    for (const output of [JSON.stringify(body), logged]) {
      expect(output).not.toContain(r2Secret);
      expect(output).not.toContain("TAIL");
      expect(output).not.toContain("rpc.invalid");
    }
    if (location === "cross-tick") {
      expect(body.error).toBe(CROSS_TICK_USER_MESSAGE);
      expect(info).toHaveBeenCalledOnce();
      expect(inspect(info.mock.calls)).toContain("cross-tick depth");
    } else {
      expect(info).not.toHaveBeenCalled();
      expect(body.error).toContain(location === "fallback" ? "Request failed" : "provider failed");
    }
    if (location === "transactionError") expect(body.error).toContain("E_UPSTREAM");
    if (location === "stack") expect(logged).toContain("/app/test.ts:1:2");
    if (location === "cause") expect(logged).toContain("TypeError");
  },
);

it("keeps public wallet diagnostics while both console sinks redact identities", async () => {
  const wallet = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const normal = `Token program failed: design=retry; mytoken=missing; tokenizer=ready; wallet=${wallet}`;
  expect((await apiError(new Error(normal), "Failed").json()).error).toBe(normal);
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  expect((await apiError(new Error(`cross-tick depth; wallet=${wallet}`), "Failed").json()).error).toBe(CROSS_TICK_USER_MESSAGE);
  expect(inspect(vi.spyOn(console, "error").mock.calls, { depth: null })).not.toContain(wallet);
  expect(inspect(info.mock.calls, { depth: null })).not.toContain(wallet);
});

const reviewSecret = "REVIEW_SYNTHETIC_ONLY_20261027";
it.each([
  `Authorization: Bearer ${reviewSecret}`,
  `Authorization: Basic ${reviewSecret}+TAIL==`,
  JSON.stringify({ "api-key": reviewSecret }),
  JSON.stringify({ authorization: `Bearer ${reviewSecret}` }),
  encodeURIComponent(`https://rpc.invalid/?api-key=${reviewSecret}`),
])("redacts B1 text in API logs and responses: %s", async (credential) => {
  const nested = new TypeError(`nested diagnostic ${credential}`);
  nested.stack = `TypeError: ${credential}\n    at fetchRpc (/app/rpc.ts:12:3)`;
  const cause = Object.assign(new Error(`provider failed ${credential}`, { cause: nested }), { code: "E_UPSTREAM" });
  cause.stack = `Error: ${credential}\n    at quote (/app/quote.ts:24:5)`;
  // Exercise both the ordinary message and CompoundSendError's public cause path.
  for (const error of [cause, new CompoundSendError(cause, false)]) {
    const response = apiError(error, `Quote failed ${credential}`);
    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body.error).toContain("provider failed");
    expect(body.error.length).toBeLessThanOrEqual(220);
    expect(body.sent).toBe(error instanceof CompoundSendError ? false : undefined);
    expect(JSON.stringify(body)).not.toContain(reviewSecret);
    expect(JSON.stringify(body)).not.toContain("TAIL");
    expect(JSON.stringify(body)).not.toContain("rpc.invalid");
  }
  const calls = vi.spyOn(console, "error").mock.calls;
  const logged = inspect(calls, { depth: null, customInspect: false });
  expect(calls).toHaveLength(2);
  expect(logged).not.toContain(reviewSecret);
  expect(logged).not.toContain("TAIL");
  expect(logged).not.toContain("rpc.invalid");
  expect(logged).toContain("E_UPSTREAM");
  expect(logged).toContain("nested diagnostic");
  expect(logged).toContain("/app/rpc.ts:12:3");
  expect(logged).toContain("/app/quote.ts:24:5");
});

it("returns safe 503 and exact retry metadata for upstream quota failure", async () => {
  const errorLog = vi.spyOn(console, "error");
  const response = selectedApiError(new JupiterHttpError(429, "/swap/v2/build", 3_001, "api-key=private"), "failed");
  expect(response.status).toBe(503);
  expect(response.headers.get("Retry-After")).toBe("4");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: "Jupiter rate limit reached. Please retry later.",
    code: "jupiter_rate_limited", retryAfterMs: 3_001 });
  expect(errorLog).not.toHaveBeenCalled();
});

it("does not fabricate retry timing when headers are missing", async () => {
  const response = selectedApiError(new JupiterHttpError(503, "/swap/v2/build"), "failed");
  expect(response.status).toBe(503);
  expect(response.headers.get("Retry-After")).toBeNull();
  expect(await response.json()).toMatchObject({ code: "jupiter_unavailable" });
});

it("keeps validation and genuine no-route failures at 400", async () => {
  const response = selectedApiError(new Error("Insufficient input asset balance"), "failed");
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "Insufficient input asset balance" });
});

it("returns a coded user-facing body for add-liquidity no-route", async () => {
  const response = selectedApiError(new SelectedNoRouteError("SPCX", "INTC", "spcx", "intc"), "Quote failed");
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: "No route from SPCX to INTC within the transaction size limit. Try USDC, SOL, or one of the pool's tokens.",
    code: "jupiter_no_route",
    inputMint: "spcx",
    outputMint: "intc",
  });
});

it("does not leak Jupiter HTTP 400 when quoteRoute mapped to no-route", async () => {
  const response = selectedApiError(new JupiterNoRouteError(), "Quote failed");
  expect(response.status).toBe(400);
  const body = await response.json() as { error: string; code?: string };
  expect(body.code).toBe("jupiter_no_route");
  expect(body.error).not.toMatch(/HTTP 400/);
  expect(body.error).toMatch(/transaction size limit/);
});

it("returns a coded amount-too-small body for dust Jupiter 400s", async () => {
  const response = selectedApiError(new AmountTooSmallError(), "Quote failed");
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: "Amount too small to swap into this position — try a larger amount",
    code: "amount_too_small",
  });
});

it("returns the real cause, minimum and token mints for a genuine amount-too-small error", async () => {
  const message = "This position's price range is narrow and the pool price sits at its edge, so it needs almost only XshP…mArM. " +
    "The iNTC…FaF part of this amount is below the smallest swap Jupiter can quote. Enter at least 0.00000201 XshP…mArM.";
  const response = selectedApiError(new AmountTooSmallError({ minimumInput: "201", inputDecimals: 8,
    minorityMint: "iNTCy1qTsUEZQe3DSocLz1ZXXai34Gdw8THQh5rxFaF", majorityMint: "XshPgPdXFRWB8tP1j82rebb2Q9rPgGX37RuqzohmArM" }, message), "Quote failed");
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: message, code: "amount_too_small",
    outputMint: "iNTCy1qTsUEZQe3DSocLz1ZXXai34Gdw8THQh5rxFaF", minimumInput: "201",
    majorityMint: "XshPgPdXFRWB8tP1j82rebb2Q9rPgGX37RuqzohmArM" });
});

it("returns Jupiter's 400 body instead of bare HTTP 400", async () => {
  const response = selectedApiError(
    new JupiterHttpError(400, "/swap/v1/quote", null, "Token not tradable"), "Quote failed");
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: "Token not tradable",
    code: "jupiter_client_error",
  });
});

it("captures Jupiter 429/5xx and generic 5xx, not user-facing selected 4xx", async () => {
  const rateLimited = new JupiterHttpError(429, "/swap/v2/build", 3_001);
  selectedApiError(rateLimited, "failed");
  expect(captureApiRouteError).toHaveBeenCalledWith(rateLimited, { fallback: "failed", status: 503, quotePath: "server" });

  captureApiRouteError.mockClear();
  const unavailable = new JupiterHttpError(503, "/swap/v2/build");
  selectedApiError(unavailable, "failed");
  expect(captureApiRouteError).toHaveBeenCalledWith(unavailable, { fallback: "failed", status: 503, quotePath: "server" });

  captureApiRouteError.mockClear();
  selectedApiError(new SelectedNoRouteError("SPCX", "INTC", "spcx", "intc"), "Quote failed");
  expect(captureApiRouteError).not.toHaveBeenCalled();

  selectedApiError(new JupiterNoRouteError(), "Quote failed");
  expect(captureApiRouteError).not.toHaveBeenCalled();

  selectedApiError(new AmountTooSmallError(), "Quote failed");
  expect(captureApiRouteError).not.toHaveBeenCalled();

  selectedApiError(new JupiterHttpError(400, "/swap/v1/quote", null, "Token not tradable"), "Quote failed");
  expect(captureApiRouteError).not.toHaveBeenCalled();

  selectedApiError(new Error("Insufficient input asset balance"), "failed");
  expect(captureApiRouteError).not.toHaveBeenCalled();

  const request = new Request("https://sofinancelab.xyz/api/wallet?wallet=abc");
  const generic = new Error("Wallet scan failed");
  apiError(generic, "Wallet scan failed", 503, { request });
  expect(captureApiRouteError).toHaveBeenCalledWith(generic, {
    fallback: "Wallet scan failed",
    route: undefined,
    request,
    status: 503,
    quotePath: "server",
  });

  captureApiRouteError.mockClear();
  apiError(new Error("Invalid wallet address"), "Invalid wallet address");
  expect(captureApiRouteError).not.toHaveBeenCalled();
});

it("rethrows the expected Jupiter relay miss so the 409 is not console.error'd", () => {
  const errorLog = vi.spyOn(console, "error");
  const missing = new JupiterRelayMissingError({ method: "GET", url: "/swap/v1/quote?amount=1" });
  expect(() => apiError(missing, "Open-position quote failed")).toThrow(missing);
  expect(errorLog).not.toHaveBeenCalled();
});

it("redacts provider keys in console messages, stacks, and nested causes", async () => {
  const secret = "AUDIT_SYNTHETIC_NOT_A_REAL_SECRET";
  const url = `https://rpc.invalid/?api-key=${secret}`;
  const cause = new TypeError(`fetch failed ${url}`, {
    cause: { endpoint: url, headers: { authorization: `Bearer ${secret}` } },
  });
  cause.stack = `TypeError: fetch failed ${url}\n    at fetchRpc (/app/rpc.ts:12:3)`;
  const error = new Error(`provider failed ${url}`, { cause });
  error.stack = `Error: provider failed ${url}\n    at quote (/app/quote.ts:24:5)`;

  const response = apiError(error, `Quote failed ${url}`);
  expect(response.status).toBe(400);
  expect(JSON.stringify(await response.json())).not.toContain(secret);
  const calls = vi.spyOn(console, "error").mock.calls;
  // Inspect the actual console arguments too: JSON.stringify(Error) omits its
  // non-enumerable message/stack and would miss the original leak.
  const logged = inspect(calls, { depth: null, customInspect: false });
  expect(logged).not.toContain(secret);
  expect(logged).not.toContain("rpc.invalid");
  expect(logged).toContain("provider failed");
  expect(logged).toContain("TypeError");
  expect(logged).toContain("/app/rpc.ts:12:3");
  expect(logged).toContain("/app/quote.ts:24:5");
  expect(calls).toHaveLength(1);
});


const r4Secret = "R4_KEY_7";
const r4Other = "R4_OTHER_8";
const r4Structured = { headers: { "x-api-key": [[r4Secret], { value: r4Other }] }, code: "E_UPSTREAM" };
const r4Json = JSON.stringify(r4Structured);
const r4Forms = [r4Json, JSON.stringify({ detail: r4Json }), encodeURIComponent(r4Json),
  `api-key:{value:["${r4Secret}", "${r4Other}"]}; code=E_UPSTREAM`,
  `Bearer\n${r4Secret}+${r4Other}==`, `Authorization: Basic\r\n ${r4Secret}+${r4Other}==`,
  `%FF%61%70%69%2D%6B%65%79%3D${r4Secret}`,
  Array.from({ length: 4 }).reduce<string>((s) => encodeURIComponent(s), r4Json),
];
it.each(r4Forms.flatMap((credential, form) => r2Locations.map((location) => ({ credential, form, location }))))(
  "R4 structured/unsupported form $form via $location", async ({ credential, location }) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    let error: Error = new Error("provider failed");
    let fallback = "Request failed";
    switch (location) {
      case "message": error.message += ` ${credential}`; break;
      case "stack": error.stack = `Error: ${credential}\n    at run (/app/test.ts:1:2)`; break;
      case "cause": error.cause = new TypeError(credential); break;
      case "CompoundSendError": error = new CompoundSendError(new Error(credential)); break;
      case "fallback": error.message = ""; fallback = credential; break;
      case "transactionError": Object.assign(error, { transactionError: { detail: credential, code: "E_UPSTREAM" } }); break;
      case "logs": error = new SendTransactionError({ action: "send", signature: "", transactionMessage: "provider failed", logs: [credential] }); break;
      case "cross-tick": error.message = `cross-tick depth; ${credential}`; break;
    }
    const response = apiError(error, fallback);
    const body = await response.json();
    const calls = inspect([vi.spyOn(console, "error").mock.calls, info.mock.calls], { depth: null, customInspect: false });
    for (const output of [JSON.stringify(body), calls]) {
      expect(output).not.toContain(r4Secret);
      expect(output).not.toContain(r4Other);
    }
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body.sent).toBeUndefined();
    expect(body.error.length).toBeLessThanOrEqual(220);
    if (location === "cross-tick") {
      expect(body.error).toBe(CROSS_TICK_USER_MESSAGE);
      expect(info).toHaveBeenCalledOnce();
    }
  },
);

it("scrubs raw transactionError serialization while the logger masks the original subtree", async () => {
  const error = Object.assign(new Error("provider failed"), { transactionError: r4Structured });
  const response = await apiError(error, "Request failed").json();
  expect(response.error).toContain("E_UPSTREAM");
  expect(response.error).toContain("provider failed");
  const log = inspect(vi.spyOn(console, "error").mock.calls, { depth: null, customInspect: false });
  for (const output of [response.error, log]) {
    expect(output).not.toContain(r4Secret);
    expect(output).not.toContain(r4Other);
  }
  expect(error.transactionError).toBe(r4Structured);
  expect(JSON.stringify(r4Structured)).toContain(r4Secret);
});

const keyPolicyKeys = ["api-key", "%61pi-key", "%2561pi-key", "%252561pi-key",
  "%FF%61pi-key", "%2525252561pi-key", "%GGpi-key", "%6", String.raw`api\u002dkey`];
const keyPolicyMarker = "KEY5_MARK_9";
const keyPolicyShapes = { scalar: keyPolicyMarker, array: ["prefix", keyPolicyMarker],
  object: { nested: [keyPolicyMarker] } };
const keyPolicyLocations = ["transactionError", "cause", "headers", "compoundCause", "plainThrown", "crossTick", "serialized"];
it.each(keyPolicyKeys.flatMap((key) => Object.entries(keyPolicyShapes).flatMap(([shape, value]) =>
  keyPolicyLocations.map((location) => ({ key, shape, value, location })))))(
  "key policy $key / $shape / $location protects actual API sinks", async ({ key, value, location }) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const headers = Object.freeze({ [key]: value, "content-type": "application/json" });
    const payload = Object.freeze({ headers, code: "E_UPSTREAM", design: "retry" });
    const inputBytes = JSON.stringify(payload);
    let error: unknown = Object.assign(new TypeError("provider failed"), {
      code: "E_UPSTREAM", stack: "TypeError: provider failed\n    at keyPolicy (/app/policy.ts:4:2)",
    });
    switch (location) {
      case "transactionError": Object.assign(error as Error, { transactionError: payload }); break;
      case "cause": (error as Error).cause = payload; break;
      case "headers": Object.assign(error as Error, { headers }); break;
      case "compoundCause": error = new CompoundSendError(Object.assign(error as Error, { transactionError: payload })); break;
      case "plainThrown": error = payload; break;
      case "crossTick": Object.assign(error as Error, { message: "cross-tick depth", transactionError: payload }); break;
      case "serialized": (error as Error).message = inputBytes; break;
    }
    const response = apiError(error, "Request failed");
    const body = await response.json();
    const calls = vi.spyOn(console, "error").mock.calls;
    const output = inspect([calls, info.mock.calls], { depth: null, customInspect: false });
    expect(output).not.toContain(keyPolicyMarker);
    expect(JSON.stringify(body)).not.toContain(keyPolicyMarker);
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body.sent).toBeUndefined();
    expect(body.error.length).toBeLessThanOrEqual(220);
    expect(calls).toHaveLength(1);
    if (location !== "serialized") {
      expect(output).toContain("application/json");
      expect(Object.getPrototypeOf(calls[0]?.[1])).toBeNull();
    }
    expect(output).toContain("E_UPSTREAM");
    if (location !== "plainThrown") {
      expect(output).toContain("TypeError");
      expect(output).toContain("/app/policy.ts:4:2");
    }
    if (location === "crossTick") expect(body.error).toBe(CROSS_TICK_USER_MESSAGE);
    expect(JSON.stringify(payload)).toBe(inputBytes);
    expect(headers[key]).toBe(value);
  },
);

it("returns 422 and emits a missing-fee-ATA warning without logging a wallet", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const error = new DexError("INPUT_TOKEN_UNSUPPORTED",
    "Protocol fee account for this input token is not set up, so it is unavailable as input right now. No transaction was built; please use another token.");
  const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const response = apiError(error, "Open-position preparation failed", 400, {
    mint, route: "/api/open-prepare", op: "open-prepare", venue: "raydium-clmm",
  });
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ error: error.message, code: "INPUT_TOKEN_UNSUPPORTED" });
  expect(warn).toHaveBeenCalled();
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/wallet=/i);
  expect(selectedApiError(error, "Quote failed", { mint, route: "/api/selected-quote", op: "quote-add", venue: "raydium-clmm" }).status).toBe(422);
});

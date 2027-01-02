import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { captureException, captureMessage, setTag, setExtra, setLevel, setFingerprint } = vi.hoisted(() => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  setTag: vi.fn(),
  setExtra: vi.fn(),
  setLevel: vi.fn(),
  setFingerprint: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException,
  captureMessage,
  withScope: (callback: (scope: { setTag: typeof setTag; setExtra: typeof setExtra; setLevel: typeof setLevel; setFingerprint: typeof setFingerprint }) => void) => {
    callback({ setTag, setExtra, setLevel, setFingerprint });
  },
  getCurrentScope: () => ({ getScopeData: () => ({}) }),
  getActiveSpan: () => undefined,
  spanToJSON: () => ({})
}));

import { JupiterHttpError, JupiterUnavailableError } from "@sofinance/engine/jupiter/errors";
import { RpcHttpError } from "@sofinance/engine/rpc/errors";
import { JUPITER_API_HOST } from "@sofinance/engine/jupiter/urls";
import { JupiterNoRouteError } from "@sofinance/engine/swap/jupiter";
import { RpcUnavailableError } from "@sofinance/engine/rpc/errors";
import { RpcBehindError } from "@sofinance/engine/rpc/context-slot";
import { CompoundSendError } from "../public-error";
import { AmountTooSmallError } from "../selected-amount-error";
import { SelectedNoRouteError } from "../selected-no-route";
import {
  captureApiRouteError,
  captureGeckoRateLimitWarning,
  GECKO_RATE_LIMIT_FINGERPRINT,
  captureCleanupFailure,
  captureMissingFeeAtaWarning,
  captureQuoteSettleFailure,
  captureWalletReturnedTxFailure,
  isRpcBehindError,
  isUserFacingSelectedError,
  isUserRejectedError,
  resolveApiRoute,
  sentryErrorClass,
  shouldCaptureApiError,
} from "./capture";

beforeEach(() => {
  captureException.mockReset();
  captureMessage.mockReset();
  setTag.mockReset();
  setExtra.mockReset();
  setLevel.mockReset();
  setFingerprint.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sentryErrorClass", () => {
  it("names Jupiter and RPC failures, including CompoundSendError causes", () => {
    expect(sentryErrorClass(new JupiterHttpError(429, "/swap/v1/quote"))).toBe("JupiterHttpError");
    expect(sentryErrorClass(new JupiterUnavailableError())).toBe("JupiterUnavailableError");
    expect(sentryErrorClass(new RpcUnavailableError())).toBe("RpcUnavailableError");
    expect(sentryErrorClass(new CompoundSendError(new RpcUnavailableError(), false))).toBe("RpcUnavailableError");
    expect(sentryErrorClass(new Error("plain"))).toBe("Error");
    expect(sentryErrorClass("string")).toBe("unknown");
  });
});

describe("shouldCaptureApiError", () => {
  it("reports 5xx and Jupiter/RPC upstream, not validation 4xx or user-rejected", () => {
    expect(shouldCaptureApiError(new Error("Invalid wallet address"), 400)).toBe(false);
    expect(shouldCaptureApiError(new Error("User rejected the request."), 400)).toBe(false);
    expect(isUserRejectedError(new Error("User rejected the request."))).toBe(true);
    expect(shouldCaptureApiError(new Error("Wallet scan failed"), 503)).toBe(true);
    expect(shouldCaptureApiError(new JupiterHttpError(429, "/swap/v1/quote"), 503)).toBe(true);
    expect(shouldCaptureApiError(new JupiterHttpError(400, "/swap/v1/quote"), 400)).toBe(false);
    expect(shouldCaptureApiError(new RpcUnavailableError(), 400)).toBe(true);
  });

  it("does not report a client that hung up mid-request (ResponseAborted), even wrapped or inside an RPC message", () => {
    const aborted = Object.assign(new Error(""), { name: "ResponseAborted" });
    expect(shouldCaptureApiError(aborted, 503)).toBe(false);
    expect(shouldCaptureApiError(new Error("failed to get info about account X: ResponseAborted"), 503)).toBe(false);
    expect(shouldCaptureApiError(new Error("preview failed", { cause: aborted }), 503)).toBe(false);
    // Our own deadlines are real failures.
    expect(shouldCaptureApiError(Object.assign(new Error("signal timed out"), { name: "TimeoutError" }), 503)).toBe(true);
  });

  it("does not report user-facing selected 4xx even if status is 5xx", () => {
    const noRoute = new SelectedNoRouteError("SPCX", "INTC", "spcx", "intc");
    const dust = new AmountTooSmallError();
    const client = new JupiterHttpError(400, "/swap/v1/quote", null, "Token not tradable");
    expect(isUserFacingSelectedError(noRoute)).toBe(true);
    expect(isUserFacingSelectedError(new JupiterNoRouteError())).toBe(true);
    expect(isUserFacingSelectedError(dust)).toBe(true);
    expect(isUserFacingSelectedError(client)).toBe(true);
    expect(isUserFacingSelectedError(new JupiterHttpError(429, "/swap/v1/quote"))).toBe(false);
    expect(shouldCaptureApiError(noRoute, 400)).toBe(false);
    expect(shouldCaptureApiError(noRoute, 503)).toBe(false);
    expect(shouldCaptureApiError(new JupiterNoRouteError(), 400)).toBe(false);
    expect(shouldCaptureApiError(dust, 400)).toBe(false);
    expect(shouldCaptureApiError(dust, 503)).toBe(false);
    expect(shouldCaptureApiError(client, 400)).toBe(false);
    expect(shouldCaptureApiError(client, 500)).toBe(false);
    expect(shouldCaptureApiError(new JupiterHttpError(429, "/swap/v1/quote"), 503)).toBe(true);
    expect(shouldCaptureApiError(new JupiterHttpError(503, "/swap/v1/quote"), 503)).toBe(true);
  });
});

describe("resolveApiRoute", () => {
  it("derives /api/wallet from the request URL, not a stale stack path", () => {
    const request = new Request("https://sofinancelab.xyz/api/wallet?wallet=abc");
    expect(resolveApiRoute({ request })).toBe("/api/wallet");
    expect(resolveApiRoute({
      route: "/api/rwa-pairs",
      request,
    })).toBe("/api/rwa-pairs");
    expect(resolveApiRoute({ request: { url: "https://example.com/api/wallet" } })).toBe("/api/wallet");
  });
});

describe("captureApiRouteError", () => {
  it("is a no-op when both DSN env vars are unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    vi.stubEnv("SENTRY_DSN", "");
    captureApiRouteError(new JupiterHttpError(503, "/swap/v1/quote"), {
      request: new Request("https://example.com/api/selected-quote"),
      status: 503,
    });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("does not report validation 4xx even when a DSN is set", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    captureApiRouteError(new Error("Invalid wallet address"), {
      request: new Request("https://example.com/api/wallet"),
      status: 400,
    });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("captures 5xx with a request-derived route and error_class", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const error = new JupiterHttpError(429, "/swap/v1/quote");
    captureApiRouteError(error, {
      request: new Request("https://example.com/api/selected-quote"),
      fallback: "Quote failed",
      status: 503,
    });
    expect(captureException).toHaveBeenCalledWith(error);
    expect(setTag).toHaveBeenCalledWith("route", "/api/selected-quote");
    expect(setTag).toHaveBeenCalledWith("error_class", "JupiterHttpError");
    expect(setExtra).toHaveBeenCalledWith(
      "public_message",
      expect.not.stringMatching(/api[_-]?key|https?:\/\//i),
    );
    expect(setTag).toHaveBeenCalledWith("upstream_host", JUPITER_API_HOST);
    expect(setFingerprint).toHaveBeenCalledWith(["upstream-429", JUPITER_API_HOST, "/api/selected-quote"]);
  });

  it("tags RPC 429s with solana-rpc and never the private RPC host", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const error = new RpcHttpError(429, "RPC HTTP 429 https://user:secret@private-node.rpc.internal/v0/KEY");
    captureApiRouteError(error, {
      request: new Request("https://example.com/api/wallet"),
      fallback: "Wallet scan failed",
      status: 503,
    });
    expect(setTag).toHaveBeenCalledWith("upstream_host", "solana-rpc");
    expect(setFingerprint).toHaveBeenCalledWith(["upstream-429", "solana-rpc", "/api/wallet"]);
    expect(setTag.mock.calls.flat().join(" ")).not.toContain("private-node.rpc.internal");
  });

  it("reports an isolated GeckoTerminal 429 as a warning with a stable fingerprint", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    captureGeckoRateLimitWarning({ reason: "upstream request failed (429)" });
    expect(captureMessage).toHaveBeenCalledWith("GeckoTerminal rate limited (429)", "warning");
    expect(setLevel).toHaveBeenCalledWith("warning");
    expect(setFingerprint).toHaveBeenCalledWith([GECKO_RATE_LIMIT_FINGERPRINT]);
    captureApiRouteError(new Error("throttled (429); cooling down 20s"), {
      route: "/api/mcp",
      fallback: "MCP tool call failed",
      status: 400,
    });
    expect(captureException).toHaveBeenCalled();
    expect(setFingerprint).toHaveBeenCalledWith([GECKO_RATE_LIMIT_FINGERPRINT]);
  });
});

describe("captureQuoteSettleFailure", () => {
  it("is a no-op when both DSN env vars are unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    vi.stubEnv("SENTRY_DSN", "");
    captureQuoteSettleFailure(new Error("Quote did not settle"), { pair: "HOODx/HOOD", amount: "5", rangeWidth: "tight", rounds: 4 });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("reports pair, amount, range width and rounds without a wallet", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const error = new Error("Quote did not settle");
    captureQuoteSettleFailure(error, { pair: "HOODx/HOOD", amount: "5", rangeWidth: "micro", rounds: 6, quotePath: "browser" });
    expect(captureException).toHaveBeenCalledWith(error);
    expect(setTag).toHaveBeenCalledWith("quote_settle", "did_not_settle");
    expect(setTag).toHaveBeenCalledWith("error_class", "Error");
    expect(setExtra).toHaveBeenCalledWith("pair", "HOODx/HOOD");
    expect(setExtra).toHaveBeenCalledWith("amount", "5");
    expect(setExtra).toHaveBeenCalledWith("range_width", "micro");
    expect(setExtra).toHaveBeenCalledWith("rounds", 6);
    expect(setTag).toHaveBeenCalledWith("quote_path", "browser");
    expect(setExtra.mock.calls.map((call) => call[0])).not.toContain("wallet");
    // Quotes moving is expected market behaviour with a retry message, not an application error.
    expect(setLevel).toHaveBeenCalledWith("warning");
  });
});

describe("captureWalletReturnedTxFailure", () => {
  it("reports the compact diagnostic and no wallet extra", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const error = new Error("Wallet removed or changed a required instruction (unmatched #1 program=CAMMCzo5; returned=[ComputeBudget111111111111111111111111111111,L2TEx])");
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    captureWalletReturnedTxFailure(error);
    expect(String(logged.mock.calls[0]?.[0])).toContain("unmatched #1 program=CAMMCzo5");
    expect(captureException).toHaveBeenCalledWith(error);
    expect(setTag).toHaveBeenCalledWith("error_class", "wallet_returned_tx_mismatch");
    expect(setExtra).toHaveBeenCalledWith("diagnostic", error.message);
    expect(setExtra.mock.calls.map((call) => call[0])).not.toContain("wallet");
    logged.mockRestore();
  });

  it("ignores unrelated errors", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    captureWalletReturnedTxFailure(new Error("User rejected the request"));
    expect(captureException).not.toHaveBeenCalled();
  });
});

describe("RPC node behind the read slot", () => {
  const raw = new Error("failed to get info for accounts: Minimum context slot has not been reached");
  it("recognises the wrapped error and the raw JSON-RPC text", () => {
    expect(isRpcBehindError(new RpcBehindError(raw))).toBe(true);
    expect(isRpcBehindError(raw)).toBe(true);
    expect(isRpcBehindError(new Error("Simulation failed: custom program error"))).toBe(false);
  });
  it("is still reported at 503 but as a warning, with the plain public message", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const error = new RpcBehindError(raw);
    captureApiRouteError(error, { route: "/api/selected-state", status: 503 });
    expect(captureException).toHaveBeenCalledWith(error);
    expect(setLevel).toHaveBeenCalledWith("warning");
    expect(setTag).toHaveBeenCalledWith("rpc_behind", "true");
    expect(setExtra).toHaveBeenCalledWith("public_message", expect.stringMatching(/a few seconds behind the network.*Nothing was sent/));
  });
  it("leaves other 5xx errors at error level", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    captureApiRouteError(new Error("boom"), { route: "/api/selected-state", status: 503 });
    expect(captureException).toHaveBeenCalled();
    expect(setLevel).not.toHaveBeenCalled();
  });
});

describe("refresh failure classification", () => {
  const password = "super-secret-db-password";
  const databaseUrl = `postgres://sofinance_owner:${password}@ep-private.neon.tech/sofinance`;

  it("records SQLSTATE, name, and job without the connection string", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const error = Object.assign(new Error(`connect failed ${databaseUrl} DATABASE_URL=${databaseUrl}`), { code: "08006" });
    error.name = "PostgresError";
    captureApiRouteError(error, { route: "/api/internal/rwa-refresh", fallback: "RWA refresh temporarily unavailable", status: 503, job: "rwa-refresh" });
    const captured = captureException.mock.calls[0]?.[0] as Error & { pgCode?: string; stack?: string };
    expect(captured).not.toBe(error);
    expect(captured.name).toBe("PostgresError");
    expect(captured.pgCode).toBe("08006");
    expect(captured.message).toBe("RWA refresh temporarily unavailable");
    expect(captured.stack).not.toContain(password);
    expect(setTag).toHaveBeenCalledWith("error_name", "PostgresError");
    expect(setTag).toHaveBeenCalledWith("pg_code", "08006");
    expect(setTag).toHaveBeenCalledWith("job", "rwa-refresh");
    expect(setTag).toHaveBeenCalledWith("route", "/api/internal/rwa-refresh");
    expect(setExtra).toHaveBeenCalledWith("public_message", "RWA refresh temporarily unavailable");
    const payload = JSON.stringify([captureException.mock.calls, setTag.mock.calls, setExtra.mock.calls], (_key, item) => (
      item instanceof Error ? { ...item, name: item.name, message: item.message, stack: item.stack } : item
    ));
    expect(payload).not.toContain(password);
    expect(payload).not.toContain("postgres://");
    expect(payload).not.toContain("DATABASE_URL");
    expect(payload).not.toContain("neon.tech");
  });

  it("records an upstream HTTP status and a store code", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const error = Object.assign(new Error("LEASE_LOST"), { code: "LEASE_LOST", status: 409 });
    captureApiRouteError(error, { route: "/api/internal/rwa-refresh", fallback: "Job lease was lost before completion", status: 503, job: "rwa-apr-refresh" });
    expect(captureException).toHaveBeenCalledWith(error);
    expect(setTag).toHaveBeenCalledWith("http_status", "409");
    expect(setTag).toHaveBeenCalledWith("store_code", "LEASE_LOST");
    expect(setTag).toHaveBeenCalledWith("job", "rwa-apr-refresh");
    expect(setTag).toHaveBeenCalledWith("error_name", "Error");
  });
});

describe("captureCleanupFailure", () => {
  const extras = { stage: "confirming", transactions: 1, sources: 4, elapsedMs: 91_000, rebroadcasts: 2, detail: "unknown: Failed to fetch" };
  it("is a no-op when both DSN env vars are unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", ""); vi.stubEnv("SENTRY_DSN", "");
    captureCleanupFailure("expired-unlanded", extras);
    expect(captureException).not.toHaveBeenCalled();
  });
  it("tags the flow, reason and stage, groups by reason, and carries counts but no wallet or signature", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    captureCleanupFailure("expired-unlanded", extras);
    expect(setTag).toHaveBeenCalledWith("flow", "compound-cleanup");
    expect(setTag).toHaveBeenCalledWith("cleanup_reason", "expired-unlanded");
    expect(setTag).toHaveBeenCalledWith("cleanup_stage", "confirming");
    expect(setExtra).toHaveBeenCalledWith("rebroadcasts", 2);
    expect(setExtra).toHaveBeenCalledWith("elapsed_ms", 91_000);
    expect(setExtra.mock.calls.map((call) => call[0]).sort()).toEqual(["detail", "elapsed_ms", "rebroadcasts", "sources", "transactions"]);
  });
  it("records blockhash, sign, broadcast and confirm durations when they are known", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    captureCleanupFailure("expired-unlanded", { ...extras, blockhashToSignMs: 12_000, signToBroadcastMs: 800, broadcastToConfirmMs: 64_000 });
    expect(setExtra).toHaveBeenCalledWith("blockhash_to_sign_ms", 12_000);
    expect(setExtra).toHaveBeenCalledWith("sign_to_broadcast_ms", 800);
    expect(setExtra).toHaveBeenCalledWith("broadcast_to_confirm_ms", 64_000);
    expect((captureException.mock.calls[0]![0] as Error).message).toBe("Compound cleanup did not complete: expired-unlanded");
  });
  it("never throws into the flow", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    captureException.mockImplementationOnce(() => { throw new Error("sentry down"); });
    expect(() => captureCleanupFailure("chain-failed", extras)).not.toThrow();
  });
});

describe("captureMissingFeeAtaWarning", () => {
  it("logs a warning and sends a Sentry warning with mint, route, op and venue", () => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.us.sentry.io/1");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    captureMissingFeeAtaWarning({
      mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      route: "/api/dex/meteora-dlmm/open",
      op: "open",
      venue: "meteora-dlmm",
    });
    expect(warn).toHaveBeenCalled();
    expect(setLevel).toHaveBeenCalledWith("warning");
    expect(setTag).toHaveBeenCalledWith("mint", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    expect(setTag).toHaveBeenCalledWith("route", "/api/dex/meteora-dlmm/open");
    expect(setTag).toHaveBeenCalledWith("op", "open");
    expect(setTag).toHaveBeenCalledWith("venue", "meteora-dlmm");
    expect(captureMessage).toHaveBeenCalledWith("Missing fee-wallet ATA", "warning");
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    expect(logged).not.toMatch(/secret|private[_-]?key/i);
  });
});

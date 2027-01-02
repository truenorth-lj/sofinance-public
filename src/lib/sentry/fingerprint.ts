import type { ErrorEvent } from "@sentry/nextjs";
import { JUPITER_API_HOST } from "@sofinance/engine/jupiter/urls";
import { JupiterHttpError, JupiterUnavailableError } from "@sofinance/engine/jupiter/errors";
import { RpcHttpError, RpcUnavailableError } from "@sofinance/engine/rpc/errors";
import { CompoundSendError } from "../public-error";

const HOSTNAME = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/i;
const URL_HOST = /https?:\/\/(?:[^/\s"'@]+@)?(\[[0-9a-f:.]+\]|[^/\s"'?#:]+)/i;
const RATE_LIMIT_TEXT = /(?:Jupiter|RPC) HTTP 429\b|\bHTTP 429\b/;
const HYDRATION_TEXT = /Minified React error #418\b|Hydration failed|Text content does not match server-rendered HTML/i;

function readCause(error: unknown): unknown {
  try {
    return error && typeof error === "object" ? (error as { cause?: unknown }).cause : undefined;
  } catch {
    return undefined;
  }
}

function httpStatusOf(error: unknown): number | undefined {
  if (error instanceof CompoundSendError && error.cause !== undefined) return httpStatusOf(error.cause);
  if (error instanceof JupiterHttpError || error instanceof RpcHttpError) return error.status;
  const cause = readCause(error);
  if (cause !== undefined && cause !== error) return httpStatusOf(cause);
  return undefined;
}

function hostFromText(text: string): string | undefined {
  const match = text.match(URL_HOST);
  const host = match?.[1]?.replace(/^\[|\]$/g, "").toLowerCase();
  return host && HOSTNAME.test(host) ? host : undefined;
}

function safeHost(value: unknown): string | undefined {
  return typeof value === "string" && HOSTNAME.test(value) ? value.toLowerCase() : undefined;
}

/** Stable upstream host for grouping. Never a URL, path, or credential. */
export function upstreamHostForError(error: unknown): string {
  if (error instanceof CompoundSendError && error.cause !== undefined) return upstreamHostForError(error.cause);
  if (error instanceof JupiterHttpError || error instanceof JupiterUnavailableError) return JUPITER_API_HOST;
  const cause = readCause(error);
  if (cause !== undefined && cause !== error) {
    const nested = upstreamHostForError(cause);
    if (nested !== "upstream") return nested;
  }
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const fromUrl = hostFromText(text);
  if (fromUrl) return fromUrl;
  if (error instanceof RpcHttpError || error instanceof RpcUnavailableError) return "solana-rpc";
  if (/jupiter/i.test(text)) return JUPITER_API_HOST;
  if (/\brpc\b/i.test(text)) return "solana-rpc";
  return "upstream";
}

function isRateLimited(error: unknown): boolean {
  if (httpStatusOf(error) === 429) return true;
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return RATE_LIMIT_TEXT.test(text);
}

/** Capture-time fingerprint for API errors that otherwise split on sanitized message text. */
export function fingerprintForApiError(error: unknown, route: string | undefined): string[] | undefined {
  if (!isRateLimited(error)) return undefined;
  return ["upstream-429", upstreamHostForError(error), route ?? "unknown"];
}

function eventText(event: ErrorEvent): string {
  const pieces: string[] = [];
  try {
    if (typeof event.message === "string") pieces.push(event.message);
  } catch { /* ignore */ }
  try {
    for (const value of event.exception?.values ?? []) {
      try {
        if (value.value) pieces.push(value.value);
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return pieces.join(" ");
}

function eventRoute(event: ErrorEvent): string {
  try {
    const route = event.tags && typeof event.tags === "object" ? (event.tags as { route?: unknown }).route : undefined;
    if (typeof route === "string" && route) return route;
  } catch { /* ignore */ }
  return "unknown";
}

function eventHost(event: ErrorEvent, text: string): string {
  try {
    const tagged = event.tags && typeof event.tags === "object" ? (event.tags as { upstream_host?: unknown }).upstream_host : undefined;
    const host = safeHost(tagged);
    if (host) return host;
  } catch { /* ignore */ }
  return hostFromText(text) ?? (/jupiter/i.test(text) ? JUPITER_API_HOST : /\brpc\b/i.test(text) ? "solana-rpc" : "upstream");
}

function alreadyFingerprinted(event: ErrorEvent): boolean {
  try {
    return Array.isArray(event.fingerprint) && event.fingerprint.length > 0;
  } catch {
    return false;
  }
}

/**
 * Group duplicate issues that Sentry would otherwise split (429s by host + route, React #418 by route).
 * Leaves an existing fingerprint alone. Never throws.
 */
export function applyStableFingerprint<T extends ErrorEvent>(event: T): T {
  try {
    if (alreadyFingerprinted(event)) return event;
    const text = eventText(event);
    const status = event.tags && typeof event.tags === "object" ? (event.tags as { http_status?: unknown }).http_status : undefined;
    if (status === "429" || status === 429 || RATE_LIMIT_TEXT.test(text)) {
      event.fingerprint = ["upstream-429", eventHost(event, text), eventRoute(event)];
      return event;
    }
    if (HYDRATION_TEXT.test(text)) {
      event.fingerprint = ["react-hydration", "418", eventRoute(event)];
    }
  } catch { /* grouping must never drop the event */ }
  return event;
}

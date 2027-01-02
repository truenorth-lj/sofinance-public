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

function isRpcError(error: unknown): boolean {
  if (error instanceof RpcHttpError || error instanceof RpcUnavailableError) return true;
  if (error instanceof CompoundSendError && error.cause !== undefined) return isRpcError(error.cause);
  const cause = readCause(error);
  if (cause !== undefined && cause !== error) return isRpcError(cause);
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /\bRPC HTTP\b|Solana RPC is temporarily unavailable|\brpc\b/i.test(text) && hostFromText(text) !== undefined;
}

/** Stable upstream host for grouping. Never a URL, path, credential, or private RPC hostname. */
export function upstreamHostForError(error: unknown): string {
  if (error instanceof CompoundSendError && error.cause !== undefined) return upstreamHostForError(error.cause);
  if (error instanceof JupiterHttpError || error instanceof JupiterUnavailableError) return JUPITER_API_HOST;
  // RPC errors must not inherit a host parsed from the message or cause URL.
  if (error instanceof RpcHttpError || error instanceof RpcUnavailableError) return "solana-rpc";
  const cause = readCause(error);
  if (cause !== undefined && cause !== error) {
    const nested = upstreamHostForError(cause);
    if (nested !== "upstream") return nested;
  }
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (isRpcError(error)) return "solana-rpc";
  const fromUrl = hostFromText(text);
  if (fromUrl) return fromUrl;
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

const RPC_ERROR_TYPE = /^(?:RpcHttpError|RpcUnavailableError)$/;
const RPC_EVENT_TEXT = /\bRPC HTTP\b|Solana RPC is temporarily unavailable/i;
const ALLOWED_UPSTREAM_HOST = new Set([JUPITER_API_HOST, "solana-rpc", "upstream"]);

function eventLooksLikeRpc(event: ErrorEvent, text: string): boolean {
  try {
    const klass = event.tags && typeof event.tags === "object" ? ownDataValue(event.tags, "error_class") : undefined;
    if (typeof klass === "string" && RPC_ERROR_TYPE.test(klass)) return true;
  } catch { /* ignore */ }
  try {
    for (const value of event.exception?.values ?? []) {
      try {
        if (typeof value.type === "string" && RPC_ERROR_TYPE.test(value.type)) return true;
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  return RPC_EVENT_TEXT.test(text);
}

function eventHost(event: ErrorEvent, text: string): string {
  if (eventLooksLikeRpc(event, text)) return "solana-rpc";
  try {
    const tagged = event.tags && typeof event.tags === "object" ? (event.tags as { upstream_host?: unknown }).upstream_host : undefined;
    const host = safeHost(tagged);
    if (host) return host;
  } catch { /* ignore */ }
  return hostFromText(text) ?? (/jupiter/i.test(text) ? JUPITER_API_HOST : /\brpc\b/i.test(text) ? "solana-rpc" : "upstream");
}

function rpcHostLabel(host: string): boolean {
  return /(^|[.-])rpc([.-]|$)/i.test(host) || host === "api.mainnet-beta.solana.com";
}

function ownDataValue(target: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}

function collectLeakedRpcHosts(event: ErrorEvent): Set<string> {
  const leaked = new Set<string>();
  const remember = (value: unknown) => {
    if (typeof value !== "string") return;
    const host = safeHost(value) ?? hostFromText(value);
    if (host && !ALLOWED_UPSTREAM_HOST.has(host)) leaked.add(host);
  };
  try {
    if (event.tags && typeof event.tags === "object") remember(ownDataValue(event.tags, "upstream_host"));
  } catch { /* ignore */ }
  try {
    if (Array.isArray(event.fingerprint) && event.fingerprint[0] === "upstream-429") remember(event.fingerprint[1]);
  } catch { /* ignore */ }
  return leaked;
}

function scrubRpcString(value: string, leaked: Set<string>, rpcEvent: boolean): string {
  const fromUrl = hostFromText(value);
  if (fromUrl && (rpcEvent || leaked.has(fromUrl) || rpcHostLabel(fromUrl))) {
    return value.replace(/https?:\/\/[^\s"'\\]+/gi, "solana-rpc");
  }
  const host = safeHost(value);
  if (host && (leaked.has(host) || rpcHostLabel(host))) return "solana-rpc";
  let next = value;
  for (const leakedHost of leaked) {
    if (!next.toLowerCase().includes(leakedHost)) continue;
    next = next.replace(new RegExp(leakedHost.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), "solana-rpc");
  }
  return next;
}

/** Rewrite own data properties only. Never invoke accessors or replace the object. */
function scrubOwnStrings(target: object, leaked: Set<string>, rpcEvent: boolean, depth = 0): void {
  if (depth > 6) return;
  for (const key of Object.getOwnPropertyNames(target)) {
    if (key === "route") continue;
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.writable) continue;
    const value = descriptor.value;
    if (typeof value === "string") {
      const next = scrubRpcString(value, leaked, rpcEvent);
      if (next !== value) (target as Record<string, unknown>)[key] = next;
    } else if (value && typeof value === "object") {
      scrubOwnStrings(value, leaked, rpcEvent, depth + 1);
    }
  }
}

/** Drop a private RPC URL or hostname from tags, fingerprint, and extras. Never throws. */
export function scrubLeakedRpcHost<T extends ErrorEvent>(event: T): T {
  try {
    const text = eventText(event);
    const rpcEvent = eventLooksLikeRpc(event, text);
    const leaked = rpcEvent ? collectLeakedRpcHosts(event) : new Set<string>();
    if (event.tags && typeof event.tags === "object") {
      if (rpcEvent) {
        const current = ownDataValue(event.tags, "upstream_host");
        if (typeof current === "string" && current !== "solana-rpc") {
          const descriptor = Object.getOwnPropertyDescriptor(event.tags, "upstream_host");
          if (descriptor?.writable) (event.tags as Record<string, unknown>).upstream_host = "solana-rpc";
        }
      }
      scrubOwnStrings(event.tags, leaked, rpcEvent);
    }
    if (Array.isArray(event.fingerprint)) {
      event.fingerprint = event.fingerprint.map((part, index) => {
        if (typeof part !== "string") return part;
        if (rpcEvent && event.fingerprint?.[0] === "upstream-429" && index === 1) return "solana-rpc";
        return scrubRpcString(part, leaked, rpcEvent);
      });
    }
    if (event.extra && typeof event.extra === "object") scrubOwnStrings(event.extra, leaked, rpcEvent);
  } catch { /* scrubbing must never drop the event */ }
  return event;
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
    scrubLeakedRpcHost(event);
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

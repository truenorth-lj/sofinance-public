import { BitgetQuoteError } from "./errors";
import { bitgetSignature } from "./sign";
import type { BitgetCredentials } from "../config";

const BITGET_API_ORIGIN = "https://bopenapi.bgwapi.io";
/** Instruction Mode quote: price only, no transaction, no order. https://web3.bitget.com/en/docs/trading/instruction-mode */
export const BITGET_QUOTE_PATH = "/bgw-pro/swapx/pro/quote";
/**
 * Instruction Mode order: creates a Bitget order id (120 s deadline on Solana) and returns an unsigned transaction plus
 * its instructions and lookup tables. Nothing is sent on chain; never call it on preview paths.
 */
export const BITGET_SWAP_PATH = "/bgw-pro/swapx/pro/swap";
export const BITGET_SOLANA_CHAIN = "sol";
/**
 * Our test key is limited to 1 request per second. A second call on the same lane waits out the
 * remainder, and that wait is at most this long. A second waiter, or a wait that would not fit the
 * caller's timeout, is rejected. Callers are never queued.
 */
export const BITGET_MIN_INTERVAL_MS = 1_100;

type BitgetLane = "quote" | "order";
/** Quote and order each have their own slot, so one Buy can quote and then create its order. */
const lastRequestAt: Record<BitgetLane, number> = { quote: Number.NEGATIVE_INFINITY, order: Number.NEGATIVE_INFINITY };
/** At most one caller may be waiting on a lane. A second arrival is rejected. */
const laneWaiter: Record<BitgetLane, boolean> = { quote: false, order: false };

type RememberedQuote = { key: string; data: BitgetQuoteData; at: number };
let rememberedQuote: RememberedQuote | null = null;

/** Test helper. Clears the interval gate, any waiter, and the fresh-quote cache. */
export function resetBitgetRateGate() {
  lastRequestAt.quote = Number.NEGATIVE_INFINITY;
  lastRequestAt.order = Number.NEGATIVE_INFINITY;
  laneWaiter.quote = false;
  laneWaiter.order = false;
  rememberedQuote = null;
}

/** Remember a successful quote so a matching build can reuse it inside the interval gate. */
export function rememberBitgetQuote(key: string, data: BitgetQuoteData, at: number): void {
  rememberedQuote = { key, data, at };
}

/** A quote from the same pair, amount, and fee that is still inside the interval gate. */
export function freshBitgetQuote(key: string, at: number): BitgetQuoteData | null {
  const cached = rememberedQuote;
  if (!cached || cached.key !== key) return null;
  const age = at - cached.at;
  if (age < 0 || age >= BITGET_MIN_INTERVAL_MS) return null;
  return cached.data;
}

function logBitgetRateLimit(limiter: "local" | "upstream", httpStatus: number | null): void {
  // eslint-disable-next-line no-console -- limiter vs upstream status only; no key, secret, or wallet
  console.info(JSON.stringify({ bitgetRateLimit: true, reason: "rate_limited", detail: limiter, httpStatus }));
}

function localRateLimited(): BitgetQuoteError {
  logBitgetRateLimit("local", null);
  return new BitgetQuoteError("rate_limited", "Bitget request skipped: local 1 request per second limit", { limiter: "local" });
}

function sleepBitgetInterval(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new BitgetQuoteError("aborted", "Bitget request aborted"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new BitgetQuoteError("aborted", "Bitget request aborted"));
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Take the lane's slot. When the previous call was inside the interval, wait out the remainder
 * (never longer than {@link BITGET_MIN_INTERVAL_MS}) if it fits `timeoutMs` and nobody else is
 * already waiting. Otherwise reject. The reservation is released if the wait is aborted.
 */
async function acquireLane(lane: BitgetLane, options: BitgetRequestOptions): Promise<number> {
  if (options.signal?.aborted) throw new BitgetQuoteError("aborted", "Bitget request aborted");
  const now = options.now ?? Date.now;
  const current = now();
  const elapsed = current - lastRequestAt[lane];
  if (elapsed >= BITGET_MIN_INTERVAL_MS) {
    lastRequestAt[lane] = current;
    return 0;
  }
  const waitMs = BITGET_MIN_INTERVAL_MS - elapsed;
  if (waitMs > BITGET_MIN_INTERVAL_MS || laneWaiter[lane] || waitMs >= options.timeoutMs) throw localRateLimited();
  laneWaiter[lane] = true;
  const previous = lastRequestAt[lane];
  const reservedAt = previous + BITGET_MIN_INTERVAL_MS;
  lastRequestAt[lane] = reservedAt;
  const sleep = options.sleep ?? sleepBitgetInterval;
  try {
    await sleep(waitMs, options.signal);
    if (options.signal?.aborted) throw new BitgetQuoteError("aborted", "Bitget request aborted");
    const sentAt = now();
    if (sentAt > lastRequestAt[lane]) lastRequestAt[lane] = sentAt;
    return waitMs;
  } catch (error) {
    if (lastRequestAt[lane] === reservedAt) lastRequestAt[lane] = previous;
    throw error;
  } finally {
    laneWaiter[lane] = false;
  }
}

type BitgetPairBody = {
  fromChain: typeof BITGET_SOLANA_CHAIN; toChain: typeof BITGET_SOLANA_CHAIN;
  fromContract: string; toContract: string;
  /** Smallest-unit integer string (`amountUnit: "wei"`). */
  fromAmount: string;
  amountUnit: "wei";
  /**
   * Bitget partner (app) fee as a JSON number, `bps / 10_000`. `0.001` is 10 bps.
   * A JSON string is rejected (`error_code` 80006, `invalid field type: feeRate`).
   * `0` means no partner fee (client tests only; a missing fee wallet does not call Bitget).
   */
  feeRate: number;
  /** Real-time fee sharing. Required together with `feeRecipientAddress` when `feeRate` is not `0`. */
  feeRecipientEnabled?: true;
  /** Whitelisted main fee wallet (not its token account). Bitget credits the partner fee here in the input token. */
  feeRecipientAddress?: string;
};

export type BitgetQuoteBody = BitgetPairBody;

export type BitgetSwapBody = BitgetPairBody & {
  fromAddress: string; toAddress: string;
  /** Market returned by the quote. */
  market: string;
  /** Percent (0.5 = 0.5%), from SoFinance's SLIPPAGE_BPS. */
  slippage: number;
  /** Smallest-unit minimum output; the order must not come back below it. */
  toMinAmount: string;
  requestMod: "rich";
  solTxVersion: "v0";
};

export type BitgetQuoteData = { toAmount: bigint; market: string | null; estimateRevert: boolean | null };

export type BitgetRequestOptions = {
  credentials: BitgetCredentials;
  timeoutMs: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  now?: () => number;
  /** Test hook. Production waits with a timer that rejects when `signal` aborts. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

const SMALLEST_UNIT = /^[1-9]\d*$/;

/** The `data` object of a successful Bitget response, or a typed refusal. */
export function bitgetResponseData(payload: unknown, what: string): Record<string, unknown> {
  const root = payload && typeof payload === "object" ? payload as Record<string, unknown> : null;
  if (!root) throw new BitgetQuoteError("invalid_response", `Bitget ${what} response is not an object`);
  const errorCode = root.error_code;
  if (root.status !== 0 || (errorCode !== undefined && errorCode !== null && errorCode !== 0)) {
    throw new BitgetQuoteError("api_error", `Bitget ${what} was refused`, { errorCode: typeof errorCode === "number" || typeof errorCode === "string" ? errorCode : undefined });
  }
  const data = root.data && typeof root.data === "object" ? root.data as Record<string, unknown> : null;
  // We always send amountUnit=wei; a missing echo means amounts may be in token units, so refuse it.
  if (!data || data.amountUnit !== "wei") throw new BitgetQuoteError("invalid_response", `Bitget ${what} has no smallest-unit amounts`);
  return data;
}

/** A positive smallest-unit integer field, or a typed refusal. */
export function bitgetAmount(data: Record<string, unknown>, field: string): bigint {
  const value = data[field];
  if (typeof value !== "string" || !SMALLEST_UNIT.test(value)) {
    throw new BitgetQuoteError("invalid_response", `Bitget response has no smallest-unit ${field}`);
  }
  return BigInt(value);
}

function readQuoteData(payload: unknown): BitgetQuoteData {
  const data = bitgetResponseData(payload, "quote");
  return {
    toAmount: bitgetAmount(data, "toAmount"),
    market: typeof data.market === "string" ? data.market : null,
    estimateRevert: typeof data.estimateRevert === "boolean" ? data.estimateRevert : null,
  };
}

/** One signed POST under that lane's 1 request/second gate. Never retries a Bitget error: a miss falls back to Jupiter upstream. */
async function bitgetPost(path: string, body: object, options: BitgetRequestOptions, lane: BitgetLane): Promise<unknown> {
  const waitedMs = await acquireLane(lane, options);
  const now = options.now ?? Date.now;
  const raw = JSON.stringify(body);
  const timestamp = String(now());
  const headers = {
    "Content-Type": "application/json", Accept: "application/json",
    "x-api-key": options.credentials.apiKey, "x-api-timestamp": timestamp,
    "x-api-signature": bitgetSignature({ apiPath: path, body: raw, apiKey: options.credentials.apiKey, apiSecret: options.credentials.apiSecret, timestamp }),
  };
  const fetchBudget = options.timeoutMs - waitedMs;
  const timeout = AbortSignal.timeout(fetchBudget);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(new URL(path, BITGET_API_ORIGIN), { method: "POST", headers, body: raw, signal });
  } catch {
    if (options.signal?.aborted) throw new BitgetQuoteError("aborted", "Bitget request aborted");
    if (timeout.aborted) throw new BitgetQuoteError("timeout", `Bitget request timed out after ${options.timeoutMs} ms`);
    throw new BitgetQuoteError("network", "Bitget request failed");
  }
  if (response.status === 429) {
    logBitgetRateLimit("upstream", 429);
    throw new BitgetQuoteError("rate_limited", "Bitget rate limited", { status: 429, limiter: "upstream" });
  }
  if (!response.ok) throw new BitgetQuoteError("http", `Bitget HTTP ${response.status}`, { status: response.status });
  try { return await response.json(); } catch { throw new BitgetQuoteError("invalid_response", "Bitget response is not JSON"); }
}

/** One signed, read-only Instruction Mode quote. */
export async function bitgetQuote(body: BitgetQuoteBody, options: BitgetRequestOptions): Promise<BitgetQuoteData> {
  return readQuoteData(await bitgetPost(BITGET_QUOTE_PATH, body, options, "quote"));
}

/** One signed Instruction Mode order. Returns the raw payload; `readBitgetOrder` validates it. Sends nothing on chain. */
export async function bitgetSwapOrderPayload(body: BitgetSwapBody, options: BitgetRequestOptions): Promise<unknown> {
  return bitgetPost(BITGET_SWAP_PATH, body, options, "order");
}

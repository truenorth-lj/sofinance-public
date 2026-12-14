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
/** Our test key is limited to 1 request per second; requests closer than this are skipped, never queued. */
export const BITGET_MIN_INTERVAL_MS = 1_100;

/** Quote and order each have their own slot, so one Buy can quote and then create its order. A second call on the same lane inside the window is skipped. */
const lastRequestAt: Record<"quote" | "order", number> = { quote: Number.NEGATIVE_INFINITY, order: Number.NEGATIVE_INFINITY };

/** Test helper. */
export function resetBitgetRateGate() {
  lastRequestAt.quote = Number.NEGATIVE_INFINITY;
  lastRequestAt.order = Number.NEGATIVE_INFINITY;
}

/** Claims one lane's request slot, or reports that it was used less than `BITGET_MIN_INTERVAL_MS` ago. */
function claimSlot(lane: "quote" | "order", now: number): boolean {
  if (now - lastRequestAt[lane] < BITGET_MIN_INTERVAL_MS) return false;
  lastRequestAt[lane] = now;
  return true;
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

type BitgetQuoteData = { toAmount: bigint; market: string | null; estimateRevert: boolean | null };

export type BitgetRequestOptions = {
  credentials: BitgetCredentials;
  timeoutMs: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  now?: () => number;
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

/** One signed POST under that lane's 1 request/second gate. Never retries: a miss falls back to Jupiter upstream. */
async function bitgetPost(path: string, body: object, options: BitgetRequestOptions, lane: "quote" | "order"): Promise<unknown> {
  if (options.signal?.aborted) throw new BitgetQuoteError("aborted", "Bitget request aborted");
  const now = options.now ?? Date.now;
  if (!claimSlot(lane, now())) throw new BitgetQuoteError("rate_limited", "Bitget request skipped: 1 request per second limit");
  const raw = JSON.stringify(body);
  const timestamp = String(now());
  const headers = {
    "Content-Type": "application/json", Accept: "application/json",
    "x-api-key": options.credentials.apiKey, "x-api-timestamp": timestamp,
    "x-api-signature": bitgetSignature({ apiPath: path, body: raw, apiKey: options.credentials.apiKey, apiSecret: options.credentials.apiSecret, timestamp }),
  };
  const timeout = AbortSignal.timeout(options.timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(new URL(path, BITGET_API_ORIGIN), { method: "POST", headers, body: raw, signal });
  } catch {
    if (options.signal?.aborted) throw new BitgetQuoteError("aborted", "Bitget request aborted");
    if (timeout.aborted) throw new BitgetQuoteError("timeout", `Bitget request timed out after ${options.timeoutMs} ms`);
    throw new BitgetQuoteError("network", "Bitget request failed");
  }
  if (response.status === 429) throw new BitgetQuoteError("rate_limited", "Bitget rate limited", { status: 429 });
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

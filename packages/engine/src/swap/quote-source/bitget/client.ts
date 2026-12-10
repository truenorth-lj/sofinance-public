import { BitgetQuoteError } from "./errors";
import { bitgetSignature } from "./sign";
import type { BitgetCredentials } from "../config";

export const BITGET_API_ORIGIN = "https://bopenapi.bgwapi.io";
/** Instruction Mode quote: price only, no transaction, no order. https://web3.bitget.com/en/docs/trading/instruction-mode */
export const BITGET_QUOTE_PATH = "/bgw-pro/swapx/pro/quote";
export const BITGET_SOLANA_CHAIN = "sol";
/** Our test key is limited to 1 request per second; requests closer than this are skipped, never queued. */
export const BITGET_MIN_INTERVAL_MS = 1_100;

let lastRequestAt = Number.NEGATIVE_INFINITY;

/** Test helper. */
export function resetBitgetRateGate() {
  lastRequestAt = Number.NEGATIVE_INFINITY;
}

/** Claims the single request slot, or reports that one was used less than `BITGET_MIN_INTERVAL_MS` ago. */
function claimSlot(now: number): boolean {
  if (now - lastRequestAt < BITGET_MIN_INTERVAL_MS) return false;
  lastRequestAt = now;
  return true;
}

export type BitgetQuoteBody = {
  fromChain: typeof BITGET_SOLANA_CHAIN; toChain: typeof BITGET_SOLANA_CHAIN;
  fromContract: string; toContract: string;
  /** Smallest-unit integer string (`amountUnit: "wei"`). */
  fromAmount: string;
  amountUnit: "wei";
  /** Bitget partner (app) fee. Always 0: SoFinance's fee is accounted for outside Bitget. */
  feeRate: 0;
};

export type BitgetQuoteData = { toAmount: bigint; market: string | null; estimateRevert: boolean | null };

export type BitgetRequestOptions = {
  credentials: BitgetCredentials;
  timeoutMs: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  now?: () => number;
};

function readQuoteData(payload: unknown): BitgetQuoteData {
  const root = payload && typeof payload === "object" ? payload as Record<string, unknown> : null;
  if (!root) throw new BitgetQuoteError("invalid_response", "Bitget quote response is not an object");
  const errorCode = root.error_code;
  if (root.status !== 0 || (errorCode !== undefined && errorCode !== null && errorCode !== 0)) {
    throw new BitgetQuoteError("api_error", "Bitget quote was refused", { errorCode: typeof errorCode === "number" || typeof errorCode === "string" ? errorCode : undefined });
  }
  const data = root.data && typeof root.data === "object" ? root.data as Record<string, unknown> : null;
  const toAmount = data?.toAmount;
  // We always send amountUnit=wei; a missing echo means the amount may be in token units, so refuse it.
  if (!data || data.amountUnit !== "wei" || typeof toAmount !== "string" || !/^[1-9]\d*$/.test(toAmount)) {
    throw new BitgetQuoteError("invalid_response", "Bitget quote has no smallest-unit output amount");
  }
  return {
    toAmount: BigInt(toAmount),
    market: typeof data.market === "string" ? data.market : null,
    estimateRevert: typeof data.estimateRevert === "boolean" ? data.estimateRevert : null,
  };
}

/** One signed, read-only Instruction Mode quote. Never retries: a miss falls back to Jupiter upstream. */
export async function bitgetQuote(body: BitgetQuoteBody, options: BitgetRequestOptions): Promise<BitgetQuoteData> {
  if (options.signal?.aborted) throw new BitgetQuoteError("aborted", "Bitget quote aborted");
  const now = options.now ?? Date.now;
  if (!claimSlot(now())) throw new BitgetQuoteError("rate_limited", "Bitget quote skipped: 1 request per second limit");
  const raw = JSON.stringify(body);
  const timestamp = String(now());
  const headers = {
    "Content-Type": "application/json", Accept: "application/json",
    "x-api-key": options.credentials.apiKey, "x-api-timestamp": timestamp,
    "x-api-signature": bitgetSignature({ apiPath: BITGET_QUOTE_PATH, body: raw, apiKey: options.credentials.apiKey, apiSecret: options.credentials.apiSecret, timestamp }),
  };
  const timeout = AbortSignal.timeout(options.timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(new URL(BITGET_QUOTE_PATH, BITGET_API_ORIGIN), { method: "POST", headers, body: raw, signal });
  } catch {
    if (options.signal?.aborted) throw new BitgetQuoteError("aborted", "Bitget quote aborted");
    if (timeout.aborted) throw new BitgetQuoteError("timeout", `Bitget quote timed out after ${options.timeoutMs} ms`);
    throw new BitgetQuoteError("network", "Bitget quote request failed");
  }
  if (response.status === 429) throw new BitgetQuoteError("rate_limited", "Bitget quote rate limited", { status: 429 });
  if (!response.ok) throw new BitgetQuoteError("http", `Bitget quote HTTP ${response.status}`, { status: response.status });
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new BitgetQuoteError("invalid_response", "Bitget quote response is not JSON"); }
  return readQuoteData(payload);
}

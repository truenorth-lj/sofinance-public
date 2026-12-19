import { bitgetRateLimitFields } from "./bitget/errors";
import type { SwapQuote, SwapQuoteProvider, SwapQuoteRequest, SwapQuoteSource } from "./types";

export type SwapQuoteSelection = {
  source: SwapQuoteSource;
  /** The quote the configured source picks. */
  selected: SwapQuote;
  /** The quote SoFinance executes: the selected one when it is executable, otherwise Jupiter's. */
  execution: SwapQuote;
  jupiter: SwapQuote;
  bitget: SwapQuote | null;
  /** Why Bitget was not used when the source asked for it. */
  bitgetFailure: string | null;
  /** `local` is our interval gate; `upstream` is Bitget's HTTP 429. Set only for `rate_limited`. */
  bitgetFailureDetail?: "local" | "upstream" | null;
  /** HTTP status when Bitget itself returned 429. Absent for the local interval gate. */
  bitgetHttpStatus?: number | null;
  /** (Bitget − Jupiter) / Jupiter output in bps, when both quoted. Positive = Bitget returns more. */
  bitgetVsJupiterBps: number | null;
};

export function outputDeltaBps(candidate: bigint, baseline: bigint): number | null {
  if (baseline <= 0n) return null;
  return Number(((candidate - baseline) * 1_000_000n) / baseline) / 100;
}

/**
 * Picks a quote under `source`. Jupiter is always quoted (it is the executable route) and its errors
 * propagate unchanged. Bitget is asked only for `bitget` / `best`; any Bitget failure (no keys, rate
 * limit, timeout, HTTP or API error, bad response) falls back to Jupiter and is reported, never thrown.
 * `best` keeps the larger output; ties keep Jupiter.
 */
export async function selectSwapQuote(request: SwapQuoteRequest, providers: {
  source: SwapQuoteSource; jupiter: SwapQuoteProvider; bitget: SwapQuoteProvider;
}): Promise<SwapQuoteSelection> {
  const { source } = providers;
  const bitgetPromise = source === "jupiter" ? null : providers.bitget.quote(request).then(
    quote => ({ quote, failure: null as string | null, detail: undefined as "local" | "upstream" | undefined, httpStatus: undefined as number | undefined }),
    (error: unknown) => {
      const limit = bitgetRateLimitFields(error);
      return { quote: null, failure: providers.bitget.failureReason(error) ?? "network", detail: limit.detail, httpStatus: limit.httpStatus };
    },
  );
  const jupiter = await providers.jupiter.quote(request);
  const bitgetResult = bitgetPromise ? await bitgetPromise : { quote: null, failure: null, detail: undefined, httpStatus: undefined };
  const bitget = bitgetResult.quote;
  const selected = !bitget ? jupiter
    : source === "bitget" ? bitget
    : bitget.outAmount > jupiter.outAmount ? bitget : jupiter;
  return {
    source, selected, execution: selected.executable ? selected : jupiter, jupiter, bitget, bitgetFailure: bitgetResult.failure,
    ...(bitgetResult.detail ? { bitgetFailureDetail: bitgetResult.detail } : {}),
    ...(bitgetResult.httpStatus !== undefined ? { bitgetHttpStatus: bitgetResult.httpStatus } : {}),
    bitgetVsJupiterBps: bitget ? outputDeltaBps(bitget.outAmount, jupiter.outAmount) : null,
  };
}

/** One log line per comparison: provider ids, amounts and bps only (no keys, no wallet). */
export function formatSwapQuoteSelection(selection: SwapQuoteSelection, context: string, bitgetBlockers: readonly string[] = []): string {
  return JSON.stringify({
    swapQuoteSource: true, context, source: selection.source, selected: selection.selected.provider,
    executed: selection.execution.provider, inputAmount: selection.jupiter.inAmount.toString(),
    jupiterOut: selection.jupiter.outAmount.toString(), bitgetOut: selection.bitget?.outAmount.toString() ?? null,
    bitgetVsJupiterBps: selection.bitgetVsJupiterBps, bitgetMarket: selection.bitget?.market ?? null,
    ...(selection.bitgetFailure ? { bitgetFailure: selection.bitgetFailure } : {}),
    ...(selection.bitgetFailureDetail ? { detail: selection.bitgetFailureDetail } : {}),
    ...(typeof selection.bitgetHttpStatus === "number" ? { httpStatus: selection.bitgetHttpStatus } : {}),
    ...(selection.bitget && bitgetBlockers.length ? { bitgetExecutionBlockers: bitgetBlockers } : {}),
  });
}

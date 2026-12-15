import type { SwapProvider, SwapQuote, SwapQuoteRequest, SwapQuoteSource } from "./types";

/** The first provider that recognizes the error supplies the log reason. Anything else is `network` unless the caller classifies it. */
export function swapBuildFailure(
  error: unknown,
  providers: readonly Pick<SwapProvider, "failureReason">[],
  classify?: (error: unknown) => string | null,
): string {
  for (const provider of providers) {
    const reason = provider.failureReason(error);
    if (reason) return reason;
  }
  return classify?.(error) ?? "network";
}

function settle<T>(promise: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; reason: unknown }> {
  return promise.then(value => ({ ok: true as const, value }), (reason: unknown) => ({ ok: false as const, reason }));
}

/**
 * Runs a swap under `SWAP_QUOTE_SOURCE` against the registered providers.
 *
 * The provider with `fallback` (Jupiter) is the only one used when the source is that provider's id.
 * Another source builds that provider, and on any failure builds the fallback. `best` builds the fallback
 * and quotes every other ready provider together. An alternate is built only when its quote can be built
 * and its output is strictly larger than the fallback's, or the fallback failed. Ties keep the fallback.
 * A fallback rejection is attached before the other quotes settle, so it is not an unhandled rejection.
 *
 * Fee checks and simulation stay inside `build`. This function only chooses which provider runs.
 */
export async function selectSwapExecution<T>(input: {
  source: SwapQuoteSource;
  providers: readonly SwapProvider[];
  request: SwapQuoteRequest;
  build: (provider: SwapProvider, quote?: SwapQuote) => Promise<T>;
  quotedOut: (result: T) => bigint;
  classify?: (error: unknown) => string | null;
  /** Log context when `log` is omitted. Homepage Buy uses `spot-swap-build`. */
  context?: string;
  log?: (executed: string, failure?: string) => void;
}): Promise<T> {
  const fallback = input.providers.find(provider => provider.fallback);
  if (!fallback) throw new Error("No fallback swap provider");
  const alternates = input.providers.filter(provider => !provider.fallback);
  const describe = (error: unknown) => swapBuildFailure(error, input.providers, input.classify);
  const report = (executed: SwapProvider, failure?: string, about?: SwapProvider) => {
    const fields = failure ? (about ?? executed).failureLog(failure) : executed.executedLog();
    if (input.log) {
      input.log(executed.id, failure);
      return;
    }
    // eslint-disable-next-line no-console -- provider id and failure only; no key, secret, or wallet
    console.info(JSON.stringify({
      swapQuoteSource: true, context: input.context, source: input.source, executed: executed.id, ...fields,
    }));
  };

  if (input.source === fallback.id) return input.build(fallback);

  const named = input.source === "best" ? null : input.providers.find(provider => provider.id === input.source) ?? null;
  const candidates = input.source === "best" ? alternates : named ? [named] : [];
  const ready = candidates.filter(provider => provider.ready().ready);
  if (input.source !== "best") {
    const chosen = ready[0];
    if (!chosen) {
      const blocked = named ?? alternates[0];
      report(fallback, blocked ? blocked.ready().reason : "not_configured", blocked);
      return input.build(fallback);
    }
    try {
      const built = await input.build(chosen);
      report(chosen);
      return built;
    } catch (error) {
      report(fallback, describe(error), chosen);
      return input.build(fallback);
    }
  }

  if (!ready.length) {
    const blocked = alternates[0];
    report(fallback, blocked ? blocked.ready().reason : "not_configured", blocked);
    return input.build(fallback);
  }

  const fallbackSettled = settle(input.build(fallback));
  const quotes = await Promise.all(ready.map(async provider => {
    try {
      return { provider, quote: await provider.quote(input.request), failure: null as string | null };
    } catch (error) {
      return { provider, quote: null, failure: describe(error) };
    }
  }));
  const settled = await fallbackSettled;
  const fallbackOut = settled.ok ? input.quotedOut(settled.value) : null;
  let winner: { provider: SwapProvider; quote: SwapQuote } | null = null;
  for (const item of quotes) {
    if (!item.quote || !item.provider.canBuild(item.quote)) continue;
    if (fallbackOut !== null && item.quote.outAmount <= fallbackOut) continue;
    if (!winner || item.quote.outAmount > winner.quote.outAmount) winner = { provider: item.provider, quote: item.quote };
  }
  if (winner) {
    try {
      const built = await input.build(winner.provider, winner.quote);
      report(winner.provider);
      return built;
    } catch (error) {
      if (!settled.ok) throw settled.reason;
      report(fallback, describe(error), winner.provider);
      return settled.value;
    }
  }
  if (!settled.ok) throw settled.reason;
  const failed = quotes.find(item => item.failure);
  const everyQuoteFailed = quotes.every(item => !item.quote);
  report(fallback, everyQuoteFailed ? failed?.failure ?? undefined : undefined, failed?.provider);
  return settled.value;
}

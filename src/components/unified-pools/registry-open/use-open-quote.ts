import { useEffect, useState } from "react";
import type { OpenQuote } from "@/lib/dex/client";
import { fetchOpenQuote } from "./open-quote-client";
import { QUOTE_DEBOUNCE_MS } from "./registry-open-model";

/** One quote attempt for a serialized request: loading (no value, no error), the quote, or the error text. */
type OpenQuoteState = { key: string; value?: OpenQuote; error?: string };

/**
 * Debounced quote for the current request: asks QUOTE_DEBOUNCE_MS after the last change, aborts a stale request, and
 * pauses while a transaction runs. Returns only the attempt that matches the current request key.
 */
export function useOpenQuote(descriptorId: string, requestKey: string, wallet: string | undefined, locked: boolean): OpenQuoteState | null {
  const [quote, setQuote] = useState<OpenQuoteState | null>(null);
  useEffect(() => {
    if (!requestKey || !wallet || locked) return;
    const aborter = new AbortController();
    const timer = window.setTimeout(() => {
      setQuote({ key: requestKey });
      void fetchOpenQuote(descriptorId, requestKey, wallet, aborter.signal).then((body) => {
        setQuote({ key: requestKey, value: body });
      }).catch((error: unknown) => {
        if (aborter.signal.aborted) return;
        setQuote({ key: requestKey, error: error instanceof Error ? error.message : "The quote could not be loaded. Try again in a moment." });
      });
    }, QUOTE_DEBOUNCE_MS);
    return () => { aborter.abort(); window.clearTimeout(timer); };
  }, [requestKey, wallet, descriptorId, locked]);
  return quote && quote.key === requestKey ? quote : null;
}

import { bitgetExecutionBlockers } from "./bitget/execution";
import { BitgetQuoteError, bitgetFailureReason } from "./bitget/errors";
import { BitgetRouteError } from "./bitget/route";
import { readSwapQuoteSourceConfig, type SwapQuoteSourceConfig } from "./config";
import type { SwapQuote, SwapQuoteSource } from "./types";

export type BitgetProviderReady = { ready: boolean; reason: string };

/**
 * Whether a Bitget order may be requested. Missing keys or an execution blocker means Jupiter,
 * and no Bitget request is made. With the fee wallet configured and the router allowlisted this is ready.
 */
export function bitgetProviderReady(config: SwapQuoteSourceConfig = readSwapQuoteSourceConfig()): BitgetProviderReady {
  if (!config.bitget) return { ready: false, reason: "not_configured" };
  const blockers = bitgetExecutionBlockers();
  if (blockers.length) return { ready: false, reason: blockers.join(",") };
  return { ready: true, reason: "" };
}

/** Homepage Buy log reason. Bitget errors keep their reason; anything else is `network` unless the caller classifies it. */
export function swapBuildFailure(error: unknown, classify?: (error: unknown) => string | null): string {
  if (error instanceof BitgetRouteError) return error.reason;
  if (error instanceof BitgetQuoteError) return error.reason;
  const classified = classify?.(error);
  if (classified) return classified;
  return bitgetFailureReason(error);
}

function settle<T>(promise: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; reason: unknown }> {
  return promise.then(value => ({ ok: true as const, value }), (reason: unknown) => ({ ok: false as const, reason }));
}

/**
 * Runs the homepage Buy under `SWAP_QUOTE_SOURCE`.
 *
 * - `jupiter`: only `runJupiter`. Bitget is not quoted or built.
 * - `bitget`: build Bitget, and on any failure build Jupiter.
 * - `best`: build Jupiter and quote Bitget together. Bitget is built only when its quote is executable and
 *   either Jupiter failed or Bitget's output is strictly larger. Ties keep Jupiter. A Jupiter rejection is
 *   attached before the Bitget quote settles, so it is not an unhandled rejection.
 *
 * Fee checks and simulation stay inside `runJupiter` / `runBitget`. This function only chooses which one runs.
 */
export async function selectSwapExecution<T>(input: {
  source: SwapQuoteSource;
  ready: BitgetProviderReady;
  runJupiter: () => Promise<T>;
  quoteBitget: () => Promise<SwapQuote>;
  runBitget: (quoted?: SwapQuote) => Promise<T>;
  quotedOut: (result: T) => bigint;
  failure: (error: unknown) => string;
  log: (executed: "jupiter" | "bitget", failure?: string) => void;
}): Promise<T> {
  const { source } = input;
  if (source === "jupiter") return input.runJupiter();
  if (!input.ready.ready) {
    input.log("jupiter", input.ready.reason);
    return input.runJupiter();
  }
  if (source === "best") {
    const jupiterSettled = settle(input.runJupiter());
    let bitgetQuote: SwapQuote;
    try {
      bitgetQuote = await input.quoteBitget();
    } catch (error) {
      const jupiter = await jupiterSettled;
      if (!jupiter.ok) throw jupiter.reason;
      input.log("jupiter", input.failure(error));
      return jupiter.value;
    }
    const jupiter = await jupiterSettled;
    const jupiterOut = jupiter.ok ? input.quotedOut(jupiter.value) : null;
    const bitgetExecutable = Boolean(bitgetQuote.executable && bitgetQuote.market);
    const bitgetBetter = bitgetExecutable && (jupiterOut === null || bitgetQuote.outAmount > jupiterOut);
    if (bitgetBetter) {
      try {
        const bitget = await input.runBitget(bitgetQuote);
        input.log("bitget");
        return bitget;
      } catch (error) {
        if (!jupiter.ok) throw jupiter.reason;
        input.log("jupiter", input.failure(error));
        return jupiter.value;
      }
    }
    if (!jupiter.ok) throw jupiter.reason;
    input.log("jupiter");
    return jupiter.value;
  }
  try {
    const bitget = await input.runBitget();
    input.log("bitget");
    return bitget;
  } catch (error) {
    input.log("jupiter", input.failure(error));
    return input.runJupiter();
  }
}

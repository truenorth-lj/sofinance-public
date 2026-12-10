import { engineEnv, type EngineEnv } from "../../host";
import { SWAP_QUOTE_SOURCES, type SwapQuoteSource } from "./types";

export const DEFAULT_SWAP_QUOTE_SOURCE: SwapQuoteSource = "jupiter";
export const DEFAULT_BITGET_QUOTE_TIMEOUT_MS = 2_500;
const MAX_BITGET_QUOTE_TIMEOUT_MS = 10_000;

export type BitgetCredentials = { apiKey: string; apiSecret: string };

export type SwapQuoteSourceConfig = {
  source: SwapQuoteSource;
  /** Set only when `SWAP_QUOTE_SOURCE` was present but not one of the known values (it then falls back to Jupiter). */
  invalidSource: string | null;
  /** Null when `BGW_API_KEY` or `BGW_API_SECRET` is missing; Bitget is then skipped and Jupiter is used. */
  bitget: BitgetCredentials | null;
  bitgetTimeoutMs: number;
};

function parseSource(raw: string | undefined): { source: SwapQuoteSource; invalidSource: string | null } {
  const value = raw?.trim().toLowerCase();
  if (!value) return { source: DEFAULT_SWAP_QUOTE_SOURCE, invalidSource: null };
  const known = SWAP_QUOTE_SOURCES.find(source => source === value);
  return known ? { source: known, invalidSource: null } : { source: DEFAULT_SWAP_QUOTE_SOURCE, invalidSource: value };
}

function parseTimeout(raw: string | undefined): number {
  const value = Number(raw);
  if (!raw?.trim() || !Number.isInteger(value) || value <= 0) return DEFAULT_BITGET_QUOTE_TIMEOUT_MS;
  return Math.min(value, MAX_BITGET_QUOTE_TIMEOUT_MS);
}

/**
 * Server-only quote source settings, read on every call (host-injected env, never `process.env`).
 * Unset, empty or unknown `SWAP_QUOTE_SOURCE` means `jupiter`: today's behaviour, no Bitget request.
 */
export function readSwapQuoteSourceConfig(env: EngineEnv = engineEnv()): SwapQuoteSourceConfig {
  const apiKey = env.BGW_API_KEY?.trim();
  const apiSecret = env.BGW_API_SECRET?.trim();
  return {
    ...parseSource(env.SWAP_QUOTE_SOURCE),
    bitget: apiKey && apiSecret ? { apiKey, apiSecret } : null,
    bitgetTimeoutMs: parseTimeout(env.BITGET_QUOTE_TIMEOUT_MS),
  };
}

/**
 * Client entry point for DEX metadata and capabilities (DESIGN.md §1.4). Components import only from here (or
 * `@/lib/dex/types`); native EVM wallet bindings use the separate `./evm-client` entry.
 * This metadata entry carries no server code, SDK or protocol module.
 */
export { dexDescriptors } from "./descriptor-registry";

export { rangeAprRequestTarget, type RangeAprProtocol, type RangeAprOptions } from "./range-apr-client-policy";

export { uiFor, openCapabilityFor, type UiForDeps } from "./ui";

export type * from "./types";
export { DEX_IDS, isDexId, normalizeDexId, feeRuleBps } from "./types";
export type { DexAddUi } from "./types";
export { addPositionRefLabel, depositInputTokens, FIXED_SWAP_SLIPPAGE_VALUE, JUPITER_SWAP_SLIPPAGE_ROW } from "./add-ui";
export { SOLANA_SWAP_FEE_BPS } from "./fees";
export type { DexDescriptorRegistry } from "./registry";
export type { AddQuote, DepositMinimum, OpenQuote, OpenRangePreset, OpenRanges, PositionPerformance, RentQuote } from "./adapter";
export { DEPOSIT_MINIMUM_UNAVAILABLE, DEPOSIT_TOO_SMALL_PREFIX, depositTooSmallMessage, minimumDisplay } from "./deposit-minimum";
import type { AddQuote, OpenRanges } from "./adapter";
export { openSolNeed, openSolPartsFromQuote, openSolShortfall, SOL_NEED_UNKNOWN_COPY, type OpenSolParts, type OpenSolPartsResult, type OpenSolQuote } from "./sol-need";
export { addSolNeed, addMaxAllowanceLamports, maxNativeSolAddLamports, ADD_DEFAULT_ALLOWANCE_LAMPORTS, ADD_SIGNATURE_LAMPORTS } from "./add-sol-budget";

/**
 * The preset ranges a pool can be opened with, worked out by the server from on-chain state (POST
 * /api/dex/[dex]/open-ranges). Independent of the volume / APR feed. Rejects with the server's plain reason.
 */
/** Shown when the server could not load a pool's ranges (5xx / no answer): plain words, never an error code. */
export const OPEN_RANGES_UNAVAILABLE = "We couldn't load this pool right now. Try again in a few minutes.";

export async function fetchOpenRanges(dexId: string, poolId: string, signal?: AbortSignal): Promise<OpenRanges> {
  const response = await fetch(`/api/dex/${encodeURIComponent(dexId)}/open-ranges`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ poolId }), cache: "no-store", ...(signal ? { signal } : {}),
  });
  const body = await response.json().catch(() => null) as (OpenRanges & { error?: string }) | null;
  if (!response.ok || !body || !Array.isArray(body.presets)) {
    // A refusal (4xx) carries the server's plain reason; a server or upstream failure never shows its message or code.
    throw new Error(response.status >= 400 && response.status < 500 && body?.error ? body.error : OPEN_RANGES_UNAVAILABLE);
  }
  return body;
}
export { dexTxAdapter, DEX_PREPARE_TIMEOUT_MS, type DexPreparedStep, type DexStepInput, type DexStepOp } from "./tx-adapter";
export { dexPositionLabel, dexPositionRangeText, fetchDexPerformance, fetchDexPositions, positionDescriptorsFor } from "./positions-client";

/** The server refused this Add check with a plain reason a retry cannot change (e.g. an input token the DEX does not take). */
export class AddCheckRefusedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "AddCheckRefusedError";
  }
}

/**
 * Pre-build check of an Add (POST /api/dex/[dex]/quote-add): today the "too small for this range" minimum. Resolves
 * `{}` when the DEX has no such check. A refusal (a 4xx that carries a code and a plain reason, never a rate limit) rejects
 * with `AddCheckRefusedError`; a server, upstream or network failure rejects with a generic error to retry.
 */
export async function fetchAddQuote(dexId: string, body: { owner: string; positionKey: string; input: { token: string; amountRaw: string } },
  signal?: AbortSignal): Promise<AddQuote> {
  const response = await fetch(`/api/dex/${encodeURIComponent(dexId)}/quote-add`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", ...(signal ? { signal } : {}),
  });
  const parsed = await response.json().catch(() => null) as (AddQuote & { error?: string; code?: string }) | null;
  if (response.ok && parsed) return parsed;
  if (response.status >= 400 && response.status < 500 && response.status !== 429 && parsed?.code && parsed.error) throw new AddCheckRefusedError(parsed.error);
  throw new Error(parsed?.error || `The add could not be checked (server error ${response.status}). Try again in a moment.`);
}

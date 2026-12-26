import "@/lib/engine-host";
import "server-only";

import { PublicKey } from "@solana/web3.js";
import { isJupiterUpstreamError, asJupiterUserError } from "@sofinance/engine/jupiter";
import type { PositionKey, RangeStatus } from "@/lib/unified-positions/model";
import { DexError } from "./errors";

// Helpers the Orca Whirlpool and Byreal CLMM adapters share: created-token-account field, position-key parsing,
// the error guard every method runs inside, and the range-status map used when listing positions.

/** Snapshot range side → the unified row's rangeStatus. */
export const CLMM_RANGE_STATUS: Record<"inside" | "below" | "above", RangeStatus> = { inside: "in", below: "below", above: "above" };

/** Never echo an RPC or API URL (they can carry keys) inside an error message. */
export const scrubEndpoint = (message: string) => message.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[endpoint]");

export const createdList = (items: { mint: string; rentLamports: bigint }[]) =>
  (items.length ? { createsTokenAccounts: items.map((item) => ({ mint: item.mint, rentLamports: item.rentLamports.toString() })) } : {});

/** A CLMM position key names the position NFT mint (like Raydium), not the position account. */
export function createClmmNativeIdOf(source: string, copy: { notThisVenue: string; invalidAddress: string }) {
  const prefix = `${source}:`;
  return function nativeIdOf(key: PositionKey) {
    if (!key.startsWith(prefix)) throw new DexError("INVALID_REQUEST", copy.notThisVenue);
    try {
      return new PublicKey(key.slice(prefix.length)).toBase58();
    } catch {
      throw new DexError("INVALID_REQUEST", copy.invalidAddress);
    }
  };
}

/**
 * Maps a thrown value to a DexError. Venue-specific cases (Orca's unlisted-pool message) run after the shared
 * Jupiter / fee-account mapping and before the generic UPSTREAM wrap, matching the original adapter order.
 */
export function createClmmDexErrorMapper(options: {
  completedMessage: (scrubbed: string) => string;
  extra?: (error: unknown) => unknown | undefined;
}) {
  return function toDexError(error: unknown): unknown {
    if (error instanceof DexError) return error;
    // The Jupiter browser relay collects missing responses from this throw; it must pass through unchanged.
    if (error instanceof Error && error.name === "JupiterRelayMissingError") return error;
    if (error instanceof Error && error.name === "SwapFeeAccountMissingError") return new DexError("INPUT_TOKEN_UNSUPPORTED", error.message);
    if (isJupiterUpstreamError(error)) return new DexError("UPSTREAM", asJupiterUserError(error).message);
    const extra = options.extra?.(error);
    if (extra !== undefined) return extra;
    const message = error instanceof Error ? error.message : String(error);
    return new DexError("UPSTREAM", scrubEndpoint(options.completedMessage(message)));
  };
}

export function createClmmGuarded(toDexError: (error: unknown) => unknown) {
  return async function guarded<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      throw toDexError(error);
    }
  };
}

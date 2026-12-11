import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import { isJupiterUpstreamError, asJupiterUserError } from "@sofinance/engine/jupiter";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { METEORA_POOL_NOT_SUPPORTED, type getMeteoraPositionPerformance, type MeteoraListedPosition } from "@/lib/dex/meteora-dlmm/positions";
import type { PositionKey } from "@/lib/unified-positions/model";
import type { DexFeeStrategy } from "../adapter";
import type { DexDescriptor, FeePolicy } from "../types";
import { DexError, type DexUnsupportedError } from "../errors";
import { meteoraDlmmDescriptor } from "./descriptor";
import type { MeteoraOpenDeps } from "./open.server";
import type { MeteoraLegQuote, MeteoraUsdPrices } from "./minimum.server";
import type { MeteoraPoolList } from "./pools.server";

// What the Meteora adapter's method groups share: its types, the options, the per-adapter context,
// position-key parsing and the error guard every method runs inside.

/** The positions row, before the grid step is attached. */
export type MeteoraPositionRow = Pick<MeteoraListedPosition, "positionAccount" | "poolId" | "mintA" | "mintB" | "lowerBinId" | "upperBinId" | "activeBinId" | "liquidity">;

/**
 * What a Meteora `UnifiedPosition.native` carries. `tickCurrent` is activeBinId * binStep and
 * `tickSpacing` is binStep, the same encoding the range math uses when binStep is 1.
 */
export type MeteoraDlmmNative = MeteoraPositionRow & { binStep: number; tickSpacing: number; tickCurrent: number };

export type MeteoraDlmmAdapterOptions = {
  connection?: () => Connection;
  feeConfig?: () => SwapFeeConfig;
  listedPool?: MeteoraPoolList;
  /**
   * Overrides the descriptor's fee policy. Only for tests and local setups that want no fee: pass an explicit
   * policy whose open rule is "none". A charging policy without a fee wallet is always refused.
   */
  feePolicy?: FeePolicy;
  /** Reads a position's performance report (default `getMeteoraPositionPerformance`: chain history + Jupiter prices). */
  readPerformance?: typeof getMeteoraPositionPerformance;
  /** Prices one swap leg for the quote-time "too small for this range" check (default: a Jupiter quote, no build). */
  quoteLeg?: MeteoraLegQuote;
  /** USD prices for the same check's quote-free rule when the input is USDC (default: Jupiter price v3). */
  usdPrices?: MeteoraUsdPrices;
};

/** What createMeteoraDlmmAdapter builds once and every method group reads. */
export type MeteoraAdapterContext = {
  readonly options: MeteoraDlmmAdapterOptions;
  readonly descriptor: DexDescriptor;
  readonly fees: DexFeeStrategy;
  readonly deps: () => MeteoraOpenDeps;
  readonly notYet: (capability: { supported: boolean; reason?: string }) => DexUnsupportedError;
};

export const SOURCE = meteoraDlmmDescriptor.id;
const KEY_PREFIX = `${SOURCE}:`;

/** Never echo an RPC or API URL (they can carry keys) inside an error message. */
const scrub = (message: string) => message.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[endpoint]");

/** Every error leaving the adapter is a DexError with the real cause in plain words. */
function toMeteoraDexError(error: unknown): unknown {
  if (error instanceof DexError) return error;
  // The Jupiter browser relay collects missing responses from this throw; it must pass through unchanged.
  if (error instanceof Error && error.name === "JupiterRelayMissingError") return error;
  if (error instanceof Error && error.name === "SwapFeeAccountMissingError") return new DexError("INPUT_TOKEN_UNSUPPORTED", error.message);
  if (error instanceof Error && error.message === METEORA_POOL_NOT_SUPPORTED) return new DexError("UNSUPPORTED", error.message);
  if (isJupiterUpstreamError(error)) return new DexError("UPSTREAM", asJupiterUserError(error).message);
  const message = error instanceof Error ? error.message : String(error);
  return new DexError("UPSTREAM", scrub(`The Meteora request could not be completed: ${message}`));
}

export async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toMeteoraDexError(error);
  }
}

export function nativeIdOf(key: PositionKey) {
  if (!key.startsWith(KEY_PREFIX)) throw new DexError("INVALID_REQUEST", "That position key is not a Meteora position.");
  const id = key.slice(KEY_PREFIX.length);
  try {
    return new PublicKey(id).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "That Meteora position key is not a valid Solana address.");
  }
}

import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import { isJupiterUpstreamError, asJupiterUserError } from "@sofinance/engine/jupiter";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import type { PositionKey } from "@/lib/unified-positions/model";
import type { DexFeeStrategy } from "../adapter";
import type { DexDescriptor, FeePolicy } from "../types";
import { DexError } from "../errors";
import { byrealClmmDescriptor } from "./descriptor";
import type { ByrealOpenDeps } from "./open.server";
import type { getByrealPositionPerformance } from "./position-reads.server";

// What the Byreal adapter's method groups share: its types, the options, the per-adapter context,
// position-key parsing, the error guard every method runs inside, and the created-token-account field.

export type ByrealClmmNative = {
  positionMint: string; positionAccount: string; poolId: string; mintA: string; mintB: string;
  tickLower: number; tickUpper: number; tickCurrent: number; tickSpacing: number; liquidity: string;
};

export type ByrealAdapterOptions = {
  connection?: () => Connection;
  feeConfig?: () => SwapFeeConfig;
  /** Reads a position's performance report (default `getByrealPositionPerformance`: chain history + Jupiter prices). */
  readPerformance?: typeof getByrealPositionPerformance;
  descriptor?: DexDescriptor;
  feePolicy?: FeePolicy;
};

/** What createByrealClmmAdapter builds once and every method group reads. */
export type ByrealAdapterContext = {
  readonly options: ByrealAdapterOptions;
  readonly descriptor: DexDescriptor;
  readonly fees: DexFeeStrategy;
  readonly connectionOf: () => Connection;
  /** Resolves when the descriptor supports the capability, rejects with DexUnsupportedError otherwise. */
  readonly allowed: (capability: { supported: boolean }) => Promise<void>;
  readonly caps: DexDescriptor["capabilities"];
  readonly deps: () => ByrealOpenDeps;
};

export const SOURCE = byrealClmmDescriptor.id;
const KEY_PREFIX = `${SOURCE}:`;

const scrub = (message: string) => message.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[endpoint]");

function toDexError(error: unknown): unknown {
  if (error instanceof DexError) return error;
  if (error instanceof Error && error.name === "JupiterRelayMissingError") return error;
  if (error instanceof Error && error.name === "SwapFeeAccountMissingError") return new DexError("INPUT_TOKEN_UNSUPPORTED", error.message);
  if (isJupiterUpstreamError(error)) return new DexError("UPSTREAM", asJupiterUserError(error).message);
  const message = error instanceof Error ? error.message : String(error);
  return new DexError("UPSTREAM", scrub(`The Byreal request could not be completed: ${message}`));
}

export async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toDexError(error);
  }
}

export function nativeIdOf(key: PositionKey) {
  if (!key.startsWith(KEY_PREFIX)) throw new DexError("INVALID_REQUEST", "That position key is not a Byreal position.");
  try {
    return new PublicKey(key.slice(KEY_PREFIX.length)).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "That Byreal position key is not a valid Solana address.");
  }
}

export const createdList = (items: { mint: string; rentLamports: bigint }[]) =>
  (items.length ? { createsTokenAccounts: items.map((item) => ({ mint: item.mint, rentLamports: item.rentLamports.toString() })) } : {});

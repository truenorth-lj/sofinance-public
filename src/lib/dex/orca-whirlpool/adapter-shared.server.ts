import "@/lib/engine-host";
import "server-only";

import type { Connection } from "@solana/web3.js";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { ORCA_POOL_NOT_SUPPORTED, type getOrcaPositionPerformance } from "@/lib/dex/orca-whirlpool/positions";
import type { DexFeeStrategy } from "../adapter";
import type { DexDescriptor, FeePolicy } from "../types";
import { DexError } from "../errors";
import { createClmmDexErrorMapper, createClmmGuarded, createClmmNativeIdOf } from "../clmm-adapter-shared.server";
import { orcaWhirlpoolDescriptor } from "./descriptor";
import type { OrcaOpenDeps } from "./open.server";

// What the Orca adapter's method groups share: its types, the options, the per-adapter context,
// position-key parsing, the error guard every method runs inside, and the created-token-account field.

export { createdList } from "../clmm-adapter-shared.server";

/** What an Orca `UnifiedPosition.native` carries: the position NFT, its PDA, pool and ticks. */
export type OrcaWhirlpoolNative = {
  positionMint: string; positionAccount: string; poolId: string; mintA: string; mintB: string;
  tickLower: number; tickUpper: number; tickCurrent: number; tickSpacing: number; liquidity: string;
};

export type OrcaWhirlpoolAdapterOptions = {
  connection?: () => Connection;
  /** Reads a position's performance report (default `getOrcaPositionPerformance`: chain history + Jupiter prices). */
  readPerformance?: typeof getOrcaPositionPerformance;
  feeConfig?: () => SwapFeeConfig;
  /** The descriptor to serve (default `orcaWhirlpoolDescriptor`; tests pass `orcaWhirlpoolDescriptorFor(true)`). */
  descriptor?: DexDescriptor;
  /** Overrides the descriptor's fee policy (tests / local setups that want no fee). A charging policy without a fee wallet is refused. */
  feePolicy?: FeePolicy;
};

/** What createOrcaWhirlpoolAdapter builds once and every method group reads. */
export type OrcaAdapterContext = {
  readonly options: OrcaWhirlpoolAdapterOptions;
  readonly descriptor: DexDescriptor;
  readonly fees: DexFeeStrategy;
  readonly connectionOf: () => Connection;
  /** Resolves when the descriptor supports the capability, rejects with DexUnsupportedError otherwise. */
  readonly allowed: (capability: { supported: boolean }) => Promise<void>;
  readonly caps: DexDescriptor["capabilities"];
  readonly deps: () => OrcaOpenDeps;
};

export const SOURCE = orcaWhirlpoolDescriptor.id;

const toOrcaDexError = createClmmDexErrorMapper({
  completedMessage: (message) => `The Orca request could not be completed: ${message}`,
  extra: (error) => (error instanceof Error && error.message === ORCA_POOL_NOT_SUPPORTED ? new DexError("UNSUPPORTED", error.message) : undefined),
});

export const guarded = createClmmGuarded(toOrcaDexError);

/** An Orca position key names the position NFT mint (like Raydium), not the position account. */
export const nativeIdOf = createClmmNativeIdOf(SOURCE, {
  notThisVenue: "That position key is not an Orca position.",
  invalidAddress: "That Orca position key is not a valid Solana address.",
});

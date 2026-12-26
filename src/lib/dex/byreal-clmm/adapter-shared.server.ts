import "@/lib/engine-host";
import "server-only";

import type { Connection } from "@solana/web3.js";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import type { DexFeeStrategy } from "../adapter";
import type { DexDescriptor, FeePolicy } from "../types";
import { createClmmDexErrorMapper, createClmmGuarded, createClmmNativeIdOf } from "../clmm-adapter-shared.server";
import { byrealClmmDescriptor } from "./descriptor";
import type { ByrealOpenDeps } from "./open.server";
import type { getByrealPositionPerformance } from "./position-reads.server";

// What the Byreal adapter's method groups share: its types, the options, the per-adapter context,
// position-key parsing, the error guard every method runs inside, and the created-token-account field.

export { createdList } from "../clmm-adapter-shared.server";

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

const toDexError = createClmmDexErrorMapper({
  completedMessage: (message) => `The Byreal request could not be completed: ${message}`,
});

export const guarded = createClmmGuarded(toDexError);

export const nativeIdOf = createClmmNativeIdOf(SOURCE, {
  notThisVenue: "That position key is not a Byreal position.",
  invalidAddress: "That Byreal position key is not a valid Solana address.",
});

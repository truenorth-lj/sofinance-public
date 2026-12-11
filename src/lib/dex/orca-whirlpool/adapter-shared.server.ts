import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import { isJupiterUpstreamError, asJupiterUserError } from "@sofinance/engine/jupiter";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { ORCA_POOL_NOT_SUPPORTED, type getOrcaPositionPerformance } from "@/lib/dex/orca-whirlpool/positions";
import type { PositionKey } from "@/lib/unified-positions/model";
import type { DexFeeStrategy } from "../adapter";
import type { DexDescriptor, FeePolicy } from "../types";
import { DexError } from "../errors";
import { orcaWhirlpoolDescriptor } from "./descriptor";
import type { OrcaOpenDeps } from "./open.server";

// What the Orca adapter's method groups share: its types, the options, the per-adapter context,
// position-key parsing, the error guard every method runs inside, and the created-token-account field.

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
const KEY_PREFIX = `${SOURCE}:`;

/** Never echo an RPC or API URL (they can carry keys) inside an error message. */
const scrub = (message: string) => message.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[endpoint]");

function toOrcaDexError(error: unknown): unknown {
  if (error instanceof DexError) return error;
  // The Jupiter browser relay collects missing responses from this throw; it must pass through unchanged.
  if (error instanceof Error && error.name === "JupiterRelayMissingError") return error;
  if (error instanceof Error && error.name === "SwapFeeAccountMissingError") return new DexError("INPUT_TOKEN_UNSUPPORTED", error.message);
  if (isJupiterUpstreamError(error)) return new DexError("UPSTREAM", asJupiterUserError(error).message);
  if (error instanceof Error && error.message === ORCA_POOL_NOT_SUPPORTED) return new DexError("UNSUPPORTED", error.message);
  const message = error instanceof Error ? error.message : String(error);
  return new DexError("UPSTREAM", scrub(`The Orca request could not be completed: ${message}`));
}

export async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toOrcaDexError(error);
  }
}

/** An Orca position key names the position NFT mint (like Raydium), not the position account. */
export function nativeIdOf(key: PositionKey) {
  if (!key.startsWith(KEY_PREFIX)) throw new DexError("INVALID_REQUEST", "That position key is not an Orca position.");
  try {
    return new PublicKey(key.slice(KEY_PREFIX.length)).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "That Orca position key is not a valid Solana address.");
  }
}

export const createdList = (items: { mint: string; rentLamports: bigint }[]) =>
  (items.length ? { createsTokenAccounts: items.map((item) => ({ mint: item.mint, rentLamports: item.rentLamports.toString() })) } : {});

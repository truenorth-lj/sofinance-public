/**
 * Reclaim rent: the shapes shared by the scan, the transaction builder, the API and the Portfolio dialog.
 * Plain data only (strings and numbers), so a scan result crosses the API and goes into a permit summary unchanged.
 */

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
/** Stablecoin accounts people reuse all the time: closing one only costs the rent again, so they start unticked (LJ 12/15). */
export const UNSELECTED_BY_DEFAULT_MINTS: ReadonlySet<string> = new Set([USDC_MINT, USDT_MINT]);

import type { DexId } from "@/lib/dex/types";

/** An account a transaction closes. `required`: its rent always returns; otherwise (a position NFT mint) it may or may not close. */
export type ClosedAccount = { address: string; lamports: number; required: boolean };

type ItemBase = {
  /** The item's primary account address; unique within a scan. */
  id: string;
  /** Pre-selected in the dialog. */
  defaultSelected: boolean;
  closes: ClosedAccount[];
  /** Rent that always returns to the wallet (the sum of the required closes). */
  rentLamports: number;
};

/** An empty token account (or a wSOL account with no balance): closed as is. */
export type ReclaimEmptyTokenItem = ItemBase & {
  kind: "close-empty";
  address: string; mint: string; program: string; decimals: number; isAta: boolean;
};

/** A temporary account the wallet created itself (a seeded harvest account) that still holds dust: the whole balance moves to the main account first. */
export type ReclaimSweepItem = ItemBase & {
  kind: "sweep-and-close";
  address: string; mint: string; program: string; decimals: number;
  /** Raw balance moved to `destination`. */
  amount: string;
  /** The wallet's associated token account for the mint. */
  destination: string;
  /** The destination does not exist yet and the transaction creates it (idempotently). */
  createDestination: boolean;
  /** Rent the wallet pays to create the missing destination; set only when createDestination is true. */
  destinationRentLamports?: number;
};

/** A liquidity position with no liquidity and nothing owed: closing it burns the NFT (where there is one) and returns the rent. */
export type ReclaimPositionItem = ItemBase & {
  kind: "close-position";
  dex: DexId;
  positionAddress: string;
  /** Position NFT mint, token account and token program (CLMM venues; Meteora positions have no NFT). */
  nftMint?: string; nftAccount?: string; nftProgram?: string;
  poolId?: string;
};

export type ReclaimTokenItem = ReclaimEmptyTokenItem | ReclaimSweepItem;
export type ReclaimItem = ReclaimTokenItem | ReclaimPositionItem;

export const KEPT_REASONS = [
  "position-nft", "holds-balance", "native-balance", "frozen", "delegate", "close-authority", "unsupported-extension",
  "withheld-fees", "transfer-hook", "transfer-fee", "paused", "destination-unusable", "unverified-origin", "native-mint",
] as const;
export type KeptReason = (typeof KEPT_REASONS)[number];

/** An account the scan looked at and left alone, with why. */
export type KeptAccount = { address: string; mint: string; reason: KeptReason };

export type ReclaimScan = {
  wallet: string;
  items: ReclaimItem[];
  kept: KeptAccount[];
  /** Some accounts could not be checked (history read budget, RPC limits): scanning again may find more. */
  incomplete: boolean;
};

export const isSweep = (item: ReclaimItem): item is ReclaimSweepItem => item.kind === "sweep-and-close";

export function totalRentLamports(items: readonly ReclaimItem[]): number {
  return items.reduce((sum, item) => sum + item.rentLamports, 0);
}

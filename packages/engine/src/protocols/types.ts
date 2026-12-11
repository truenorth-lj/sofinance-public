import type { Connection, PublicKey } from "@solana/web3.js";
import type { buildAndSimulateCompound, compileCompoundTransaction } from "./raydium/flows/compound-atomic";
import type { buildPositionExitInstructions } from "./raydium/flows/lp-exit-instructions";
import type { buildAndSimulateOpenPosition } from "./raydium/flows/open-atomic";
import type { getOpenPositionQuoteBundle } from "./raydium/flows/open-quote";
import type { estimateOpenPositionRent } from "./raydium/flows/open-rent";
import type { readOpenPoolState } from "./raydium/flows/open-state";
import type { readSelectedPositionState } from "./raydium/flows/selected-state";
import type { compoundProtocolInstructions } from "../swap/receipt";
import type { MultiplierHint } from "../valuation/types";
import type { discoverWallet } from "./raydium/flows/wallet-discovery";

/**
 * Concentrated-liquidity protocols the engine can build for. Only Raydium CLMM
 * is implemented today; Orca Whirlpools and Meteora DLMM land in later PRs.
 */
export const PROTOCOL_IDS = ["raydium-clmm"] as const;
export type ProtocolId = (typeof PROTOCOL_IDS)[number];
export const DEFAULT_PROTOCOL: ProtocolId = "raydium-clmm";

/**
 * Protocols whose pools can be listed (read-only discovery). A superset of
 * PROTOCOL_IDS: Orca pools are discoverable before Orca can build
 * transactions, and `getProtocolAdapter` only accepts a `ProtocolId`.
 * "uniswap-v4-rhc" is Uniswap v4 on Robinhood Chain (EVM, chain 4663; read-only,
 * `protocols/uniswap-v4/discovery.ts`). "meteora-dlmm" is Meteora DLMM
 * (read-only, `protocols/meteora/discovery.ts`). "byreal-clmm" is Byreal CLMM
 * (one allowlisted pool, `protocols/byreal/`).
 */
export const POOL_PROTOCOL_IDS = ["raydium-clmm", "orca-whirlpool", "uniswap-v4-rhc", "meteora-dlmm", "byreal-clmm"] as const;
export type PoolProtocolId = (typeof POOL_PROTOCOL_IDS)[number];

/**
 * One protocol's open / add / compound / exit / read surface.
 *
 * The SoFinance swap fee is deliberately NOT part of this contract: fees are
 * collected by the shared swap legs (`swap/fee.ts`, `swap/collection.ts`), so an
 * adapter only ever contributes protocol instructions and never sees the fee
 * wallet. Builder signatures currently mirror the Raydium functions one-for-one.
 * `readPositionAccounts` and `readUncollectedFees` are the shared valuation reads;
 * Raydium's implementation lives in `protocols/raydium/position-snapshot.ts`.
 */
/** Multiplier hint of each pool mint; null when the mint account could not be read or decoded (the asset stays unknown). */
export type PairMintHints = { a: MultiplierHint | null; b: MultiplierHint | null };

export type UncollectedFeesRead = { a: bigint; b: bigint; mintHints: PairMintHints };

export type ClmmPositionAccounts = {
  positionAccount: string;
  poolId: string;
  mintA: string;
  mintB: string;
  vaultA: string;
  vaultB: string;
  decimalsA: number;
  decimalsB: number;
  tickLower: number;
  tickUpper: number;
  tickCurrent: number;
  tickSpacing: number;
  liquidity: string;
  /** Pool sqrt price as a decimal string, the layout's `sqrtPriceX64`. */
  sqrtPriceX64: string;
  rangeSide: "below" | "inside" | "above";
  /** Round-down token amounts currently in the position. */
  amountA: bigint;
  amountB: bigint;
  /** SHA-256 of the raw personal-position account, used as a history fingerprint. */
  stateFingerprint: string;
  programId: string;
  feeGrowthGlobalA: bigint;
  feeGrowthGlobalB: bigint;
  feeGrowthInsideLastA: bigint;
  feeGrowthInsideLastB: bigint;
  tokenFeesOwedA: bigint;
  tokenFeesOwedB: bigint;
};

export type ClmmProtocolAdapter = {
  readonly id: ProtocolId;
  readonly label: string;
  readonly programId: PublicKey;
  /** Pool + wallet state for a new position. */
  readOpenPoolState: typeof readOpenPoolState;
  estimateOpenPositionRent: typeof estimateOpenPositionRent;
  getOpenPositionQuoteBundle: typeof getOpenPositionQuoteBundle;
  /** Swap legs + open position in one packet. */
  buildAndSimulateOpenPosition: typeof buildAndSimulateOpenPosition;
  /** Existing position state, shared by add, compound and exit. */
  readPositionState: typeof readSelectedPositionState;
  buildAndSimulateCompound: typeof buildAndSimulateCompound;
  compileCompoundTransaction: typeof compileCompoundTransaction;
  /** Decrease (with fee/reward harvest) and optional close. */
  buildPositionExitInstructions: typeof buildPositionExitInstructions;
  /** Wallet assets and this protocol's positions. */
  discoverWallet: typeof discoverWallet;
  /** Protocol instructions inside a parsed transaction (receipts / recovery). */
  protocolInstructions: typeof compoundProtocolInstructions;
  /** Position and pool accounts for holding-period valuation. Does not require the wallet to hold the NFT. */
  readPositionAccounts: (positionMint: string, connection: Connection) => Promise<ClmmPositionAccounts>;
  /**
   * Uncollected swap fees for a snapshot from `readPositionAccounts`, plus both mints' multiplier hints read in the
   * same batch (no extra RPC call).
   */
  readUncollectedFees: (connection: Connection, accounts: ClmmPositionAccounts) => Promise<UncollectedFeesRead>;
};

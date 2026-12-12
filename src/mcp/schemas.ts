import "@/lib/engine-host";
import { z } from "zod";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import { isSolanaSignature } from "@/lib/solana-signature";

// Solana public key validation (base58, 32-44 chars typically)
const publicKeySchema = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Invalid Solana public key");

/** Mint addresses for the two symbols the open tools name in their description. */
const INPUT_MINT_SYMBOLS: Readonly<Record<string, string>> = Object.freeze({
  SOL: NATIVE_SOL_MINT,
  USDC: USDC_MINT,
});

/** A mint address, or "SOL" / "USDC" (any case), resolved to its mint before validation. */
const inputMintSchema = z.string().transform((value) => {
  const trimmed = value.trim();
  return INPUT_MINT_SYMBOLS[trimmed.toUpperCase()] ?? trimmed;
}).pipe(publicKeySchema);

// List positions input schema
export const listPositionsSchema = z.object({
  wallet: publicKeySchema,
});
export type ListPositionsInput = z.infer<typeof listPositionsSchema>;

// Quote add liquidity input schema
export const quoteAddLiquiditySchema = z.object({
  wallet: publicKeySchema,
  positionMint: publicKeySchema,
  inputMint: publicKeySchema,
  inputKind: z.enum(["native", "token"]),
  amount: z.string().regex(/^\d+(\.\d+)?$/, "Amount must be a valid decimal number"),
  resaleFloorBps: z.number().int().min(9500).max(10000).multipleOf(10).default(9900),
  slippageToleranceBps: z.number().int().min(0).max(500).multipleOf(10).default(100),
});
export type QuoteAddLiquidityInput = z.infer<typeof quoteAddLiquiditySchema>;

// Prepare transaction input schema
export const prepareTransactionSchema = z.object({
  wallet: publicKeySchema,
  positionMint: publicKeySchema,
  inputMint: publicKeySchema,
  inputKind: z.enum(["native", "token"]),
  amount: z.string().regex(/^\d+(\.\d+)?$/, "Amount must be a valid decimal number"),
  resaleFloorBps: z.number().int().min(9500).max(10000).multipleOf(10).default(9900),
  slippageToleranceBps: z.number().int().min(0).max(500).multipleOf(10).default(100),
});
export type PrepareTransactionInput = z.infer<typeof prepareTransactionSchema>;

// Quote compound input schema
export const quoteCompoundSchema = z.object({
  wallet: publicKeySchema,
  positionMint: publicKeySchema,
  sourceSignatures: z.array(z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/)).max(3).optional(),
});
export type QuoteCompoundInput = z.infer<typeof quoteCompoundSchema>;

// Submit signed transaction input schema
export const submitSignedTransactionSchema = z.object({
  signedTransaction: z.string().max(2500, "Signed transaction too large"),
  unsignedTransaction: z.string().max(2500, "Unsigned transaction too large").optional(),
  permit: z.string(),
  wallet: publicKeySchema,
  selection: z.object({
    positionMint: publicKeySchema,
    inputMint: publicKeySchema,
    inputKind: z.enum(["native", "token"]),
  }),
  requested: z.string().regex(/^\d+$/, "Requested must be a valid integer"),
  expectedLiquidity: z.string().regex(/^\d+$/, "Expected liquidity must be a valid integer"),
  startingLiquidity: z.string().regex(/^\d+$/, "Starting liquidity must be a valid integer"),
  floorBps: z.number().int().min(9500).max(10000).multipleOf(10),
  expiresAt: z.number().int().positive(),
  lastValidBlockHeight: z.number().int().positive(),
  rangeSide: z.enum(["below", "inside", "above"]),
  startingBalances: z.object({
    input: z.string().regex(/^\d+$/),
    a: z.string().regex(/^\d+$/),
    b: z.string().regex(/^\d+$/),
  }),
});
export type SubmitSignedTransactionInput = z.infer<typeof submitSignedTransactionSchema>;

// Submit compound transaction input schema
export const submitCompoundTransactionSchema = z.object({
  signedTransaction: z.string().max(2500, "Signed transaction too large"),
  unsignedTransaction: z.string().max(2500, "Unsigned transaction too large").optional(),
  permit: z.string(),
  wallet: publicKeySchema,
  summary: z.any(), // Complex object, validated by existing code
});
export type SubmitCompoundTransactionInput = z.infer<typeof submitCompoundTransactionSchema>;

// List RWA same-asset CLMM pairs (read-only discovery)
export const listRwaPairsSchema = z.object({
  minTvl: z.number().min(0).default(0),
  /** Accepted for older clients; the list now comes from the saved pools snapshot, so it has no effect. */
  maxPages: z.number().int().min(1).max(30).default(3),
  sortBy: z.enum(["apr7d", "estimatedFeeApr", "tvl", "volume24h"]).default("apr7d"),
  /** Ticker filter, e.g. "TSLA": matches either token symbol or the pair's base ticker (case-insensitive). */
  symbol: z.string().trim().min(1).max(16).optional(),
});
export type ListRwaPairsInput = z.infer<typeof listRwaPairsSchema>;

// 7-day range APR for one listed pool, from the saved snapshot (read-only)
export const getPoolRangeAprSchema = z.object({
  poolId: publicKeySchema,
});
export type GetPoolRangeAprInput = z.infer<typeof getPoolRangeAprSchema>;

const openRangePresetSchema = z.enum(["tight", "standard", "wide", "custom"]).default("standard");

export const quoteOpenPositionSchema = z.object({
  wallet: publicKeySchema,
  poolId: publicKeySchema,
  inputMint: inputMintSchema,
  inputKind: z.enum(["native", "token"]),
  amount: z.string().regex(/^\d+(\.\d+)?$/, "Amount must be a valid decimal number"),
  rangePreset: openRangePresetSchema,
  minPrice: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  maxPrice: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  resaleFloorBps: z.number().int().min(9500).max(10000).multipleOf(10).default(9900),
  slippageToleranceBps: z.number().int().min(0).max(500).multipleOf(10).default(100),
});
export type QuoteOpenPositionInput = z.infer<typeof quoteOpenPositionSchema>;
export const prepareOpenPositionSchema = quoteOpenPositionSchema.extend({
  nftMint: publicKeySchema.optional().describe("Client-generated position NFT mint. Prefer this: wallet signs first, then the agent adds the mint signature. If omitted, open signUrl: the sign page generates the mint in the browser and the wallet still signs first."),
});
export type PrepareOpenPositionInput = z.infer<typeof prepareOpenPositionSchema>;

export const submitOpenPositionSchema = z.object({
  signedTransaction: z.string().max(2500, "Signed transaction too large"),
  unsignedTransaction: z.string().max(2500, "Unsigned transaction too large").optional(),
  permit: z.string(),
  wallet: publicKeySchema,
  summary: z.any(),
});
export type SubmitOpenPositionInput = z.infer<typeof submitOpenPositionSchema>;


// Position holding-period / realized fee APR (read-only)
export const getPositionPerformanceSchema = z.object({
  positionMint: publicKeySchema,
  wallet: publicKeySchema.optional(),
  maxSignatures: z.number().int().min(1).max(500).default(100),
  refreshHistory: z.boolean().optional().describe("Force a fresh history read after a transaction"),
  historyAfterSignatures: z.array(z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/)).max(8).optional(),
  skipPricing: z.boolean().default(false),
});
export type GetPositionPerformanceInput = z.infer<typeof getPositionPerformanceSchema>;

export const getPositionRangeStatusSchema = z.object({
  positionMint: publicKeySchema,
  wallet: publicKeySchema.optional(),
  poolId: publicKeySchema.optional(),
});
export type GetPositionRangeStatusInput = z.infer<typeof getPositionRangeStatusSchema>;

export { withdrawPrepareSchema as prepareWithdrawSchema, withdrawSubmitSchema as submitWithdrawSchema } from "@sofinance/engine/withdraw/input";

// Finality of one Solana transaction signature (read-only, no token)
export const txStatusSchema = z.object({
  signature: z.string().trim().refine(isSolanaSignature, "Invalid Solana transaction signature"),
  lastValidBlockHeight: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  commitment: z.enum(["confirmed", "finalized"]).default("confirmed"),
});
export type TxStatusInput = z.infer<typeof txStatusSchema>;

const basePoolIdSchema = z.string().trim().regex(/^(?:0x(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})|[A-Za-z][A-Za-z0-9]{0,6}(?:\.[A-Za-z])?c)$/, "Enter a pool id or a stock ticker such as NVDAc");

export const listBaseStockPoolsSchema = z.object({
  token: z.string().trim().min(1).max(32).optional().describe("Optional ticker filter, e.g. NVDAc or wdcc. Case-insensitive, including BRK.Bc"),
  minTvlUsd: z.number().nonnegative().max(1_000_000_000).optional().describe("Minimum TVL in USD. Default 1000"),
});
export type ListBaseStockPoolsInput = z.infer<typeof listBaseStockPoolsSchema>;

export const suggestRangeSchema = z.object({
  poolId: basePoolIdSchema.describe("Pool address, 32-byte Uniswap v4 pool id, or a stock ticker such as NVDAc"),
  window: z.enum(["7d", "30d"]).default("7d").describe("Hourly-close window. Default 7d"),
  priceMin: z.number().positive().optional().describe("Custom range lower price, quote per 1 base. Set with priceMax"),
  priceMax: z.number().positive().optional().describe("Custom range upper price, quote per 1 base. Set with priceMin"),
});
export type SuggestRangeInput = z.infer<typeof suggestRangeSchema>;

const baseUnit = z.string().trim().regex(/^\d+$/, "Must be a base-unit integer");
const evmAddress = z.string().trim().regex(/^0x[0-9a-fA-F]{40}$/, "Must be a 0x address");

export const buildAddLiquidityTxSchema = z.object({
  chainId: z.union([z.literal(8453), z.literal(84532)]).describe("84532 Base Sepolia, the chain a wallet may sign. 8453 is refused."),
  poolId: z.string().trim().regex(/^0x[0-9a-fA-F]{64}$/, "Pool id must be a 32-byte id"),
  recipient: evmAddress.describe("Address that receives the position"),
  amount0: baseUnit.describe("token0 maximum in base units. 0 is allowed when amount1 is positive."),
  amount1: baseUnit.describe("token1 maximum in base units. 0 is allowed when amount0 is positive."),
  tickLower: z.number().int().optional().describe("Range lower tick. Set with tickUpper, or pass prices instead."),
  tickUpper: z.number().int().optional().describe("Range upper tick. Set with tickLower."),
  priceLower: z.number().positive().optional().describe("Range lower price, token1 per 1 token0. Set with priceUpper."),
  priceUpper: z.number().positive().optional().describe("Range upper price, token1 per 1 token0. Set with priceLower."),
  sqrtPriceX96: baseUnit.optional().describe("Current sqrt price as Q64.96. When omitted, the server reads the pool's slot0."),
  slippageBps: z.number().int().min(0).max(1000).optional().describe("Price band in basis points for amount0Max and amount1Max. Default is 50."),
  deadline: z.number().int().positive().optional().describe("Unix deadline. Default is one hour from now."),
  currency0: evmAddress.optional().describe("Pool key currency0. Required unless poolId is the Stock Hours Hook pool."),
  currency1: evmAddress.optional(),
  fee: z.number().int().nonnegative().max(0xffffff).optional().describe("Uniswap fee as uint24, or 8388608 for a dynamic fee."),
  tickSpacing: z.number().int().positive().max(32767).optional(),
  hooks: evmAddress.optional(),
});
export type BuildAddLiquidityTxInput = z.infer<typeof buildAddLiquidityTxSchema>;

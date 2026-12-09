import { getAddress, type Address } from "viem";

/**
 * Stock Hours Hook pool on Base Sepolia.
 * Source: https://github.com/sofinancelab/sofinance-stock-hook (README, Live on Base Sepolia, and mcp/.mcp.json).
 * Hook bytecode is Sourcify-verified at the address below.
 * Fee units are Uniswap hundredths of a bip: 3000 = 0.30%, 10000 = 1%, 30000 = 3%.
 */
export const STOCK_HOURS_HOOK = {
  chainId: 84532 as const,
  poolId: "0x487114d6f663a7acb3923e03817e02a6b3fa8d9ce0efe5ba0a7acd2de822ccf5" as const,
  symbol0: "tSTOCK",
  symbol1: "tUSDC",
  decimals0: 18,
  decimals1: 18,
  currency0: getAddress("0x44208186282608F114c2E2B324C206d2b2644621"),
  currency1: getAddress("0xB17f3Eddb6Ee753F82F8031F2Fa23D442b0b6c7F"),
  hooks: getAddress("0xb5b3b07413FD93aE301A79a159C3956C01F9D088"),
  /** Dynamic-fee flag. The hook replaces it with the session fee. */
  fee: 0x800000,
  tickSpacing: 60,
  /** Initialized at tick 0 (price 1 tUSDC per 1 tSTOCK). */
  sqrtPriceX96: 1n << 96n,
} as const;

export const HOOK_SESSION_FEES = [
  { regime: "open", fee: 3000, label: "0.30% while the US session is open" },
  { regime: "closed", fee: 10000, label: "1% while the US session is closed" },
  { regime: "stale", fee: 30000, label: "3% when the price feed is stale" },
] as const;

export type V4PoolKey = {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
};

export function stockHoursPoolKey(): V4PoolKey {
  return {
    currency0: STOCK_HOURS_HOOK.currency0,
    currency1: STOCK_HOURS_HOOK.currency1,
    fee: STOCK_HOURS_HOOK.fee,
    tickSpacing: STOCK_HOURS_HOOK.tickSpacing,
    hooks: STOCK_HOURS_HOOK.hooks,
  };
}

export function isStockHoursPool(poolId: string): boolean {
  return poolId.toLowerCase() === STOCK_HOURS_HOOK.poolId;
}

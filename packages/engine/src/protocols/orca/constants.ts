/** Orca Whirlpools mainnet program and the main WhirlpoolsConfig. */
export const ORCA_WHIRLPOOL_PROGRAM_ID = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const ORCA_WHIRLPOOLS_CONFIG = "2LecshUwdy9xi7meFgHtFJQNSKk4KdTrcpvaB56dP2NQ";
export const ORCA_API_V2 = "https://api.orca.so/v2/solana";

export const CBBTC_MINT = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
export const WBTC_WORMHOLE_MINT = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
/** BitGo's native WBTC on Solana (plain SPL mint), distinct from the Wormhole (Portal) wrapped WBTC above. */
export const WBTC_NATIVE_MINT = "5XZw2LKTyrfvfiskJ78AMpackRjPcyCif1WhUsPDuVqQ";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
/** Jupiter Staked SOL (SPL stake pool LST). */
export const JUPSOL_MINT = "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
/** NVIDIA, Backpack Securities (Token-2022). */
export const NVDA_BACKPACK_MINT = "NVDAVuiB7hwd3m5Wa1JuHNovPaPG6BH1QNztbKFxNjv";
/** NVIDIA xStock, Backed (Token-2022). */
export const NVDAX_MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
/** SpaceX, Backpack Securities (Token-2022). */
export const SPCX_BACKPACK_MINT = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
/** SpaceX xStock, Backed (Token-2022). */
export const SPCXX_MINT = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";

export type OrcaAllowlistedPool = {
  poolAddress: string;
  mintA: string;
  mintB: string;
  /** Shared underlying (display). */
  baseSymbol: string;
  wrappedSymbol: string;
  plainSymbol: string;
  /** How the curated pair is labelled (same rule as Raydium's and Meteora's curated pools). */
  wrapKind: "same-asset" | "lst" | "stable" | "suffix-x";
};

/**
 * Curated Orca Whirlpools (main WhirlpoolsConfig). Discovery is allowlist-only: a pool is listed only when its id,
 * mint pair and WhirlpoolsConfig all match and Orca does not flag it. Order here is display order (wrapped first).
 * - cbBTC/WBTC 1 bp, tick spacing 1: the deepest same-asset Orca pool (~$1.26M TVL as of 2026-10-29).
 * - SOL/JupSOL, USDC/USDT 1 bp and NVDA/NVDAx 4 bp (adaptive fee): LJ 2026-11-30 (weekly LP scan, "add all four").
 * - SPCX/SPCXx 4 bp, tick spacing 4: LJ 2026-12-06 (add to the curated list so it appears on /pools, full parity with the other Orca pools).
 * - cbBTC/WBTC 5 bp (tick spacing 8, adaptive fee; BitGo's native WBTC mint, NOT the Wormhole WBTC of the 1 bp pool): LJ 2026-12-07 ("那其他兩個支援").
 */
export const ORCA_ALLOWLISTED_POOLS: readonly OrcaAllowlistedPool[] = Object.freeze([
  Object.freeze({
    poolAddress: "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72",
    mintA: CBBTC_MINT,
    mintB: WBTC_WORMHOLE_MINT,
    baseSymbol: "BTC",
    wrappedSymbol: "cbBTC",
    plainSymbol: "WBTC",
    wrapKind: "same-asset" as const,
  }),
  Object.freeze({
    poolAddress: "DtYKbQELgMZ3ihFUrCcCs9gy4djcUuhwgR7UpxVpP2Tg",
    mintA: WSOL_MINT,
    mintB: JUPSOL_MINT,
    baseSymbol: "SOL",
    wrappedSymbol: "SOL",
    plainSymbol: "JupSOL",
    wrapKind: "lst" as const,
  }),
  Object.freeze({
    poolAddress: "4fuUiYxTQ6QCrdSq9ouBYcTM7bqSwYTSyLueGZLTy4T4",
    mintA: USDC_MINT,
    mintB: USDT_MINT,
    baseSymbol: "USD",
    wrappedSymbol: "USDC",
    plainSymbol: "USDT",
    wrapKind: "stable" as const,
  }),
  Object.freeze({
    poolAddress: "45wDxVxFoN9zCtnQKpBN2eRbKSHb6oggRs84hMa4eTdW",
    mintA: NVDA_BACKPACK_MINT,
    mintB: NVDAX_MINT,
    baseSymbol: "NVDA",
    wrappedSymbol: "NVDAx",
    plainSymbol: "NVDA",
    wrapKind: "suffix-x" as const,
  }),
  Object.freeze({
    poolAddress: "F4nKWCptpuhXPhCaFFyWsiqNsUvVd6xVaE4HKpxmUADm",
    mintA: SPCX_BACKPACK_MINT,
    mintB: SPCXX_MINT,
    baseSymbol: "SPCX",
    wrappedSymbol: "SPCXx",
    plainSymbol: "SPCX",
    wrapKind: "suffix-x" as const,
  }),
  Object.freeze({
    poolAddress: "32fJx2PJNBVHqTPwufmeTUystaEPmUQ2WhQXFoouiWHb",
    mintA: CBBTC_MINT,
    mintB: WBTC_NATIVE_MINT,
    baseSymbol: "BTC",
    wrappedSymbol: "cbBTC",
    plainSymbol: "WBTC",
    wrapKind: "same-asset" as const,
  }),
]);

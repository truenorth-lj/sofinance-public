/**
 * Code-level flags for protocols that are not yet generally available. Like
 * `feature-flags.ts`, these are reviewed constants, not env vars: the value per
 * deployment target is fixed here and only the deployment target is read.
 */

export type DeployTarget = "production" | "preview" | "development";

/**
 * Orca Whirlpools read-only pool discovery (`/api/protocol-pools`).
 * OFF in production. Enabled on Vercel preview/development deployments so it
 * can be verified there. Anything that is not an explicit Vercel preview or
 * development deployment (including self-hosted builds) counts as production.
 */
export const ORCA_DISCOVERY_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: false,
  preview: true,
  development: true,
});

// Client bundles have no VERCEL_ENV; next.config inlines it as NEXT_PUBLIC_SOFI_DEPLOY_ENV at build time.
export function deployTarget(vercelEnv: string | undefined = process.env.NEXT_PUBLIC_SOFI_DEPLOY_ENV || process.env.VERCEL_ENV): DeployTarget {
  return vercelEnv === "preview" || vercelEnv === "development" ? vercelEnv : "production";
}

export function isOrcaDiscoveryEnabled(target: DeployTarget = deployTarget()): boolean {
  return ORCA_DISCOVERY_ENABLED[target];
}

/**
 * Orca Whirlpools read-only positions in MCP `positions_list` /
 * `position_get_performance` / `position_get_range_status` (positions the wallet
 * holds on-chain in allowlisted pools). OFF in production, same targets as above.
 */
export const ORCA_POSITIONS_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: false,
  preview: true,
  development: true,
});

export function isOrcaPositionsEnabled(target: DeployTarget = deployTarget()): boolean {
  return ORCA_POSITIONS_ENABLED[target];
}

/**
 * Byreal read-only positions in MCP `positions_list` / `position_get_performance` / `position_get_range_status`, the same
 * three reads and the same targets as Orca's: OFF in production until LJ turns the MCP position reads on for the new venues.
 */
export const BYREAL_POSITIONS_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: false,
  preview: true,
  development: true,
});

export function isByrealPositionsEnabled(target: DeployTarget = deployTarget()): boolean {
  return BYREAL_POSITIONS_ENABLED[target];
}

/**
 * Orca Whirlpools money ops (open / add / withdraw / claim / compound / recovery through `/api/dex/orca-whirlpool/*`,
 * and the Open / Manage buttons that lead there). ON in production after the clean live wallet test on the cbBTC/WBTC
 * pool (2026-12-02). Preview stays OFF (PM 2026-11-30: preview must 404 like production before launch).
 */
export const ORCA_MONEY_OPS_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: true,
  preview: false,
  development: true,
});

export function isOrcaMoneyOpsEnabled(target: DeployTarget = deployTarget()): boolean {
  return ORCA_MONEY_OPS_ENABLED[target];
}

/**
 * Byreal CLMM money ops (open / add / withdraw / recovery through `/api/dex/byreal-clmm/*`,
 * pool discovery, and the Open / Manage buttons). Same targets as Orca money ops: on in
 * production and development, off in preview. Flip `production` to turn the pool off.
 * Deposit fee matches the other Solana venues: 10 bps on each swapped leg, nothing on a pool token deposited directly. The native SOL wrap is not a swap and is not charged.
 */
export const BYREAL_MONEY_OPS_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: true,
  preview: false,
  development: true,
});

export function isByrealMoneyOpsEnabled(target: DeployTarget = deployTarget()): boolean {
  return BYREAL_MONEY_OPS_ENABLED[target];
}

/**
 * Uniswap v4 on Robinhood Chain (4663): read-only discovery of the allowlisted
 * StablePairHook pools (`/api/protocol-pools?protocol=uniswap-v4-rhc`). Enabled in
 * production, preview and development. Nothing on this path signs or sends.
 */
export const RHC_UNIV4_DISCOVERY_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: true,
  preview: true,
  development: true,
});

export function isRhcUniv4DiscoveryEnabled(target: DeployTarget = deployTarget()): boolean {
  return RHC_UNIV4_DISCOVERY_ENABLED[target];
}

/**
 * Uniswap v4 on Robinhood Chain: server-side BUILD + eth_simulateV1 of the open-position
 * transaction (`POST /api/rhc-univ4-open`). Enabled in production, preview and development.
 * The route returns unsigned calldata and Permit2 typed data only: it never signs, never
 * broadcasts. The fee recipient is the server-only env `RHC_UNIV4_FEE_WALLET`; unset/invalid fails closed.
 */
export const RHC_UNIV4_TX_BUILD_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: true,
  preview: true,
  development: true,
});

export function isRhcUniv4TxBuildEnabled(target: DeployTarget = deployTarget()): boolean {
  return RHC_UNIV4_TX_BUILD_ENABLED[target];
}

/**
 * Uniswap v4 on Robinhood Chain: the open-position page and EVM wallet flow (`/app/rhc`,
 * design §6 PR5): MetaMask connect, chain 4663 add/switch, Permit2 approve → sign → execute
 * UX and the open preview. Enabled in production, preview and development.
 */
export const RHC_UNIV4_TRADING_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: true,
  preview: true,
  development: true,
});

export function isRhcUniv4TradingEnabled(target: DeployTarget = deployTarget()): boolean {
  return RHC_UNIV4_TRADING_ENABLED[target];
}

/**
 * Real wallet requests that sign or send on Robinhood Chain (`approve(Permit2)`, the Permit2
 * signature, `execute`). Enabled in production and Vercel preview; disabled in local
 * development. These constants describe configuration, not financial validation.
 */
export const RHC_UNIV4_WALLET_SIGNING_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: true,
  preview: true,
  development: false,
});

export function isRhcUniv4WalletSigningEnabled(target: DeployTarget = deployTarget()): boolean {
  return RHC_UNIV4_WALLET_SIGNING_ENABLED[target];
}

/**
 * Uniswap v4 on Robinhood Chain: 7-day range APR (shared Solana model) for the allowlisted StablePairHook
 * pools — cron snapshot, `/api/protocol-pools/range-apr?protocol=uniswap-v4-rhc`, and the unified list
 * 7d column. ON in production (PM/LJ 2026-10-30). Easy to switch off by flipping the production value.
 */
export const RHC_APR7D_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: true,
  preview: true,
  development: true,
});

export function isRhcApr7dEnabled(target: DeployTarget = deployTarget()): boolean {
  return RHC_APR7D_ENABLED[target];
}

/**
 * Meteora DLMM read-only pool discovery (`/api/protocol-pools?protocol=meteora-dlmm`) and pool state,
 * bin-array liquidity and estimated range APR (`/api/protocol-pools/range-apr?protocol=meteora-dlmm`).
 * OFF in production, same targets as above. Nothing on this path signs or sends.
 */
export const METEORA_DLMM_DISCOVERY_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: false,
  preview: true,
  development: true,
});

export function isMeteoraDlmmDiscoveryEnabled(target: DeployTarget = deployTarget()): boolean {
  return METEORA_DLMM_DISCOVERY_ENABLED[target];
}

/**
 * Legacy Meteora DLMM preview-open flag. The `/app/meteora` and `/api/meteora-open` route were retired;
 * registry open/manage does not read this flag. Left in place so existing Vercel env vars are not
 * touched here (LJ can remove them later). OFF in production.
 */
export const METEORA_DLMM_TX_BUILD_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: false,
  preview: true,
  development: true,
});

export function isMeteoraDlmmTxBuildEnabled(target: DeployTarget = deployTarget()): boolean {
  return METEORA_DLMM_TX_BUILD_ENABLED[target];
}

/**
 * Legacy wallet-signing flag for the retired `/app/meteora` open flow. Registry flows do not read it.
 * Left in place so existing Vercel env vars are not touched here (LJ can remove them later).
 * Preview + development only; OFF in production.
 */
export const METEORA_DLMM_WALLET_SIGNING_ENABLED: Readonly<Record<DeployTarget, boolean>> = Object.freeze({
  production: false,
  preview: true,
  development: true,
});

export function isMeteoraDlmmWalletSigningEnabled(target: DeployTarget = deployTarget()): boolean {
  return METEORA_DLMM_WALLET_SIGNING_ENABLED[target];
}


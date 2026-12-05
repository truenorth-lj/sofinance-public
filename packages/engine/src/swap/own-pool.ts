import { JUPITER_MAX_ACCOUNTS, type JupiterRouteConstraints } from "../jupiter-route-retry";
import { isJupiterNoRouteError, type QuoteRoute } from "./jupiter";

/** Jupiter DEX label for Raydium concentrated-liquidity pools. */
export const RAYDIUM_CLMM_DEX = "Raydium CLMM";

/**
 * A pool a swap of its own two tokens must use. `dex` is Jupiter's label for that venue
 * (`Raydium CLMM`, `Byreal`, …). Omitted means Raydium CLMM, the historical default.
 */
export type OwnPool = { poolId: string; mintA: string; mintB: string; dex?: string };

export function ownPoolDex(pool: Pick<OwnPool, "dex"> | undefined): string {
  return pool?.dex || RAYDIUM_CLMM_DEX;
}

export function isPoolTokenPair(pool: OwnPool, inputMint: string, outputMint: string) {
  return (inputMint === pool.mintA && outputMint === pool.mintB)
    || (inputMint === pool.mintB && outputMint === pool.mintA);
}

export function ownPoolConstraints(constraints?: JupiterRouteConstraints, dex: string = RAYDIUM_CLMM_DEX): JupiterRouteConstraints {
  return { maxAccounts: Math.min(constraints?.maxAccounts ?? JUPITER_MAX_ACCOUNTS.direct, JUPITER_MAX_ACCOUNTS.direct), onlyDirectRoutes: true, dexes: dex };
}

export function assertOwnPoolRoute(route: QuoteRoute, poolId: string) {
  if (route.routePlan.length !== 1 || route.routePlan[0]?.bps !== 10_000 || route.routePlan[0].swapInfo.ammKey !== poolId)
    throw new Error("Jupiter route must use only the original pool");
}

/** Jupiter filters by DEX, not pool ID. A different CLMM is not an own-pool route. */
export async function preferOwnPoolRoute<T extends QuoteRoute>(
  poolId: string, request: (constraints?: JupiterRouteConstraints) => Promise<T>, constraints?: JupiterRouteConstraints,
  dex: string = RAYDIUM_CLMM_DEX,
): Promise<T> {
  let route: T | undefined;
  try {
    route = await request(ownPoolConstraints(constraints, dex));
  } catch (error) {
    if (!isJupiterNoRouteError(error)) throw error;
  }
  if (route) {
    // Reject the candidate before accepting any of its instructions.
    try { assertOwnPoolRoute(route, poolId); } catch { return request(constraints); }
    return route;
  }
  return request(constraints);
}

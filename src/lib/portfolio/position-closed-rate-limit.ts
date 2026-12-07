import { clientIp } from "@/lib/request-origin/client-ip";
import { slidingWindowLimiter } from "@/lib/tx-send/rate-limit";

/**
 * POST /api/position-closed. A wallet closes a handful of positions, not dozens a minute.
 * Per IP runs before the body is trusted. Per wallet runs only after the transaction is
 * signed by that wallet, so a forged signature cannot spend someone else's budget.
 */
export const POSITION_CLOSED_REQUESTS_PER_IP_PER_MINUTE = 10;
export const POSITION_CLOSED_REQUESTS_PER_WALLET_PER_MINUTE = 6;
export const POSITION_CLOSED_RETRY_AFTER_SECONDS = 60;
/** One closed-position read can make up to seven RPC calls (accounts, signatures, transactions). */
export const CLOSED_POSITIONS_REQUESTS_PER_IP_PER_MINUTE = 10;

const byIp = slidingWindowLimiter(POSITION_CLOSED_REQUESTS_PER_IP_PER_MINUTE);
const byWallet = slidingWindowLimiter(POSITION_CLOSED_REQUESTS_PER_WALLET_PER_MINUTE);
const closedReadsByIp = slidingWindowLimiter(CLOSED_POSITIONS_REQUESTS_PER_IP_PER_MINUTE);

export function positionClosedIpLimited(request: Request, now = Date.now()): boolean {
  return byIp.limited(clientIp(request), now);
}

export function positionClosedWalletLimited(wallet: string, now = Date.now()): boolean {
  return byWallet.limited(wallet, now);
}

export function closedPositionsIpLimited(request: Request, now = Date.now()): boolean {
  return closedReadsByIp.limited(clientIp(request), now);
}

/** Test hook. */
export function resetPositionClosedRateLimit() {
  byIp.reset();
  byWallet.reset();
  closedReadsByIp.reset();
}

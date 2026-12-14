import { readSwapFeeConfig } from "../../fee";
import { ALLOWED_SWAP_PROGRAM_IDS, assertAllowedSwapPrograms } from "../../jupiter";
import { BitgetQuoteError } from "./errors";
import { bitgetPartnerFeeRate } from "./order";
import { assertBitgetOrderFresh, BITGET_ROUTER_PROGRAM_ID, BitgetRouteError, type BitgetRoute } from "./route";

/**
 * Why a Bitget route may not be signed. Any blocker means the swap is built with Jupiter.
 *
 * - `partner_fee_not_applied`: the order Bitget returned does not write our fee wallet or its input-mint account,
 *   or an echoed `feeRate` / `feeRecipientAddress` / `feeAmount` disagrees with the 10 bps fee. The fee wallet
 *   being configured is not enough. A separate transfer to the fee wallet is still refused by
 *   `assertNoDirectFeeWalletInstructions`.
 * - `router_not_allowlisted`: Bitget's router program is not in ALLOWED_SWAP_PROGRAM_IDS.
 * - `expired`: the order's deadline is too close to sign.
 */
export type BitgetExecutionBlocker = "partner_fee_not_applied" | "router_not_allowlisted" | "expired";

/**
 * Blockers known before asking Bitget for an order, so no order is created while any of them stands.
 * With the fee wallet configured and the router allowlisted (LJ, 2026-12-14) this is empty.
 */
export function bitgetExecutionBlockers(
  allowlist: ReadonlySet<string> = ALLOWED_SWAP_PROGRAM_IDS,
  fee: { wallet: { toBase58(): string } | null; bps: number } = readSwapFeeConfig(),
): BitgetExecutionBlocker[] {
  const blockers: BitgetExecutionBlocker[] = [];
  if (!fee.wallet || fee.bps <= 0) blockers.push("partner_fee_not_applied");
  if (!allowlist.has(BITGET_ROUTER_PROGRAM_ID)) blockers.push("router_not_allowlisted");
  return blockers;
}

/** True when Bitget's echoed rate is the rate we charge. A missing echo is not a match by itself. */
export function partnerFeeRatesMatch(echoed: string, expected: number): boolean {
  const left = Number(echoed);
  return Number.isFinite(left) && Number.isFinite(expected) && left > 0 && Math.abs(left - expected) < 1e-12;
}

/**
 * Lowest raw partner credit that still counts as a payment.
 * The usual window is `feeAmount - 1`, but a quoted fee of 1 must not accept 0.
 */
export function bitgetPartnerFeeCreditMin(feeAmount: bigint): bigint {
  const oneBelow = feeAmount > 0n ? feeAmount - 1n : 0n;
  return oneBelow < 1n ? 1n : oneBelow;
}

/**
 * Partner-fee credit Bitget may land, in raw base units.
 * Live USDC buys credited `feeAmount` or one unit below it (200/199, 234/233, 100/99).
 * A credit of 0 is never a payment, including when `feeAmount` is 1.
 * The quoted fee stays `floor(amount * bps / 10_000)`; this does not change that math.
 * Bitget adds its own 3 bps on top (about 13 bps total).
 */
export function bitgetPartnerFeeCreditOk(feeReceived: bigint, feeAmount: bigint): boolean {
  return feeAmount >= 1n && feeReceived >= bitgetPartnerFeeCreditMin(feeAmount) && feeReceived <= feeAmount;
}

function swapWritesFeeAccount(route: BitgetRoute, addresses: string[]): boolean {
  const writable = new Set(route.swapInstruction.accounts.filter(account => account.isWritable).map(account => account.pubkey));
  return addresses.some(address => address.length > 0 && writable.has(address));
}

/**
 * Every reason this mapped route may not be signed. The partner fee is applied only when Bitget's own swap
 * instruction writes our fee wallet or its input-mint account, and any fee Bitget echoed matches that wallet,
 * the rate, and the amount. Copying those values off our request is not a check. Programs must be allowlisted
 * and the order must not be about to expire.
 */
export function bitgetRouteBlockers(
  route: BitgetRoute,
  fee: { recipient: string; feeAccount: string; feeBps: number; feeAmount: bigint },
  now = Date.now(),
): BitgetExecutionBlocker[] {
  const blockers: BitgetExecutionBlocker[] = [];
  let expectedRate: number | null = null;
  try { expectedRate = bitgetPartnerFeeRate(fee.feeBps); } catch (error) {
    if (!(error instanceof BitgetQuoteError)) throw error;
  }
  const echo = route.partnerFee;
  const echoMatches = echo === null || (
    (echo.feeRate === null || (expectedRate !== null && partnerFeeRatesMatch(echo.feeRate, expectedRate)))
    && (echo.recipient === null || echo.recipient === fee.recipient || echo.recipient === fee.feeAccount)
    && (echo.amount === null || echo.amount === fee.feeAmount.toString())
  );
  const applied = Boolean(fee.recipient) && Boolean(fee.feeAccount) && expectedRate !== null && echoMatches
    && swapWritesFeeAccount(route, [fee.recipient, fee.feeAccount]);
  if (!applied) blockers.push("partner_fee_not_applied");
  try { assertAllowedSwapPrograms(route); } catch { blockers.push("router_not_allowlisted"); }
  try { assertBitgetOrderFresh(route, now); } catch (error) {
    if (!(error instanceof BitgetRouteError)) throw error;
    blockers.push("expired");
  }
  return blockers;
}

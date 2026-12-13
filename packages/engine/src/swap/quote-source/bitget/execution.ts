import { readSwapFeeConfig } from "../../fee";
import { ALLOWED_SWAP_PROGRAM_IDS, assertAllowedSwapPrograms } from "../../jupiter";
import { BitgetQuoteError } from "./errors";
import { bitgetPartnerFeeRate } from "./order";
import { assertBitgetOrderFresh, BITGET_ROUTER_PROGRAM_ID, BitgetRouteError, type BitgetRoute } from "./route";

/**
 * Why a Bitget route may not be signed. Any blocker means the swap is built with Jupiter.
 *
 * - `partner_fee_not_applied`: SoFinance's fee is Bitget's partner `feeRate` (10 bps = `"0.001"`), paid inside the
 *   router to the whitelisted main fee wallet (`SOFINANCE_FEE_WALLET`, not its token account). The route is refused
 *   when that wallet is missing or the order was not given that rate and recipient. This is not Jupiter's ATA check:
 *   a separate transfer to the fee wallet is still refused by `assertNoDirectFeeWalletInstructions`.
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

/**
 * Every reason this mapped route may not be signed: the partner fee we send is present and matches the fee wallet
 * and bps, every top-level program is allowlisted, and the order is not about to expire.
 */
export function bitgetRouteBlockers(
  route: BitgetRoute,
  fee: { recipient: string; feeBps: number; feeAmount: bigint },
  now = Date.now(),
): BitgetExecutionBlocker[] {
  const blockers: BitgetExecutionBlocker[] = [];
  let applied = false;
  try {
    applied = Boolean(fee.recipient) && route.partnerFee?.recipient === fee.recipient
      && route.partnerFee.bps === fee.feeBps && route.partnerFee.feeRate === bitgetPartnerFeeRate(fee.feeBps)
      && route.partnerFee.amount === fee.feeAmount.toString();
  } catch (error) {
    if (!(error instanceof BitgetQuoteError)) throw error;
  }
  if (!applied) blockers.push("partner_fee_not_applied");
  try { assertAllowedSwapPrograms(route); } catch { blockers.push("router_not_allowlisted"); }
  try { assertBitgetOrderFresh(route, now); } catch (error) {
    if (!(error instanceof BitgetRouteError)) throw error;
    blockers.push("expired");
  }
  return blockers;
}

import { ALLOWED_SWAP_PROGRAM_IDS, assertAllowedSwapPrograms } from "../../jupiter";
import { assertBitgetOrderFresh, BITGET_ROUTER_PROGRAM_ID, BitgetRouteError, type BitgetRoute } from "./route";

/**
 * Why a Bitget route may not be signed. Any blocker means the swap is built with Jupiter.
 *
 * - `fee_collection_unsupported`: SoFinance's fee must be paid by the swap instruction itself into the fee wallet's
 *   pre-created input-mint account, as Jupiter's `platformFeeBps` does. Bitget's router can only pay a fee through its
 *   partner `feeRate` to a recipient configured in the Bitget portal, which we do not use (`feeRate=0`, LJ 2026-12-10),
 *   and a separate transfer to the fee wallet is refused by `assertNoDirectFeeWalletInstructions` (Phantom flags it).
 * - `router_not_allowlisted`: Bitget's router program is not in ALLOWED_SWAP_PROGRAM_IDS.
 * - `expired`: the order's deadline is too close to sign.
 */
export type BitgetExecutionBlocker = "fee_collection_unsupported" | "router_not_allowlisted" | "expired";

/**
 * Blockers known before asking Bitget for an order, so no order is created while any of them stands.
 * Fee collection has no Bitget path today, so this is never empty: Bitget stays quote-only.
 */
export function bitgetExecutionBlockers(allowlist: ReadonlySet<string> = ALLOWED_SWAP_PROGRAM_IDS): BitgetExecutionBlocker[] {
  return [
    "fee_collection_unsupported" as const,
    ...(allowlist.has(BITGET_ROUTER_PROGRAM_ID) ? [] : ["router_not_allowlisted" as const]),
  ];
}

/**
 * Every reason this mapped route may not be signed, with the same checks a Jupiter route passes:
 * the swap instruction pays exactly our fee into `feeAccount` (Jupiter: `platformFee` + writable fee account),
 * every top-level program is allowlisted, and the order is not about to expire.
 */
export function bitgetRouteBlockers(route: BitgetRoute, fee: { feeAccount: string; feeBps: number; feeAmount: bigint }, now = Date.now()): BitgetExecutionBlocker[] {
  const blockers: BitgetExecutionBlocker[] = [];
  const paysFee = route.platformFee?.feeBps === fee.feeBps && route.platformFee.amount === fee.feeAmount.toString()
    && route.swapInstruction.accounts.some(key => key.pubkey === fee.feeAccount && key.isWritable);
  if (!paysFee) blockers.push("fee_collection_unsupported");
  try { assertAllowedSwapPrograms(route); } catch { blockers.push("router_not_allowlisted"); }
  try { assertBitgetOrderFresh(route, now); } catch (error) {
    if (!(error instanceof BitgetRouteError)) throw error;
    blockers.push("expired");
  }
  return blockers;
}

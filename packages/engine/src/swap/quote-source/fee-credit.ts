import { bitgetPartnerFeeCreditMin, bitgetPartnerFeeCreditOk } from "./bitget/execution";
import type { SwapBuild } from "./types";

/**
 * Whether a simulated fee credit counts. `ata` is exact. `partner` is the adapter's window
 * (Bitget: `feeAmount - 1 <= received <= feeAmount` and `received >= 1`). The flow asks by the
 * neutral `feeCollection` on the build; it does not import a provider.
 */
export function feeCreditAccepted(kind: SwapBuild["feeCollection"], received: bigint, expected: bigint): boolean {
  return kind === "partner" ? bitgetPartnerFeeCreditOk(received, expected) : received === expected;
}

/** Label for the accepted partner window. Exact collection has no window. */
export function feeCreditWindow(kind: SwapBuild["feeCollection"], expected: bigint): string | null {
  return kind === "partner" ? `${bitgetPartnerFeeCreditMin(expected)}..${expected}` : null;
}

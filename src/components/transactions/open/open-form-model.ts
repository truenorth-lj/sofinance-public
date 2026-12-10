/**
 * The open-position form's derived state: the parsed amount, form errors, the stage shown, and why the action is blocked.
 * Pure: no React, no I/O. Copy lives here so the controller only composes it.
 */
import { parseTokenAmount } from "@sofinance/engine/amount";
import type { OpenRangePreset } from "@sofinance/engine/open-range-presets";
import { SOL_INPUT_DISABLED_MESSAGE } from "@/lib/feature-flags";
import { isSolInputBlocked } from "@/lib/sol-input-policy";
import { isNativeSolDisabledForPool, SOL_POOL_NATIVE_INPUT_MESSAGE } from "@/lib/sol-pool-native-input";
import { CANCEL_CHECK_PENDING_COPY } from "@/lib/tx-pipeline";
import type { OpenAttemptStatus } from "@/lib/open-attempt";
import type { OpenInputAsset } from "./open-input-assets";
import type { OpenSubmitStage } from "./use-open-submission";


/** The amount in base units, or null when it is empty, unparseable, or the asset is not eligible. */
export function parseOpenAmount(amount: string, asset: OpenInputAsset | null): bigint | null {
  if (!asset?.eligible || !amount) return null;
  try {
    return parseTokenAmount(amount, asset.decimals);
  } catch {
    return null;
  }
}

/** The form's own error: an unparseable amount, or a custom range without both prices. */
export function openFormError({ amount, selectedAsset, parsedAmount, rangePreset, minPrice, maxPrice }: {
  amount: string; selectedAsset: OpenInputAsset | null; parsedAmount: bigint | null;
  rangePreset: OpenRangePreset; minPrice: string; maxPrice: string;
}): string {
  return amount && selectedAsset && parsedAmount === null
    ? "Enter a valid amount"
    : rangePreset === "custom" && (!minPrice || !maxPrice)
      ? "Enter a custom min and max price (B per 1 A)"
      : "";
}

/** The stage shown: this modal's own operation, else a saved open still checking, else this pool's attempt outcome. */
export function openSubmitStage({ operationStage, pending, loaded, samePool, status }: {
  operationStage: OpenSubmitStage; pending: boolean; loaded: boolean; samePool: boolean; status: OpenAttemptStatus | null;
}): OpenSubmitStage {
  return operationStage ?? (pending && loaded ? "pending"
    : samePool && status !== "unsent" ? status : null);
}

/** Why the wallet cannot fund an open: not connected, no eligible asset (SOL input off, native SOL off for the pool), or the chosen one is not eligible. */
export function openWalletBlockedReason({ connected, selectedAsset, inputAssets, pair }: {
  connected: boolean; selectedAsset: OpenInputAsset | null; inputAssets: readonly OpenInputAsset[]; pair: { mintA: string; mintB: string } | null;
}): string | null {
  return !connected
    ? "Connect a wallet to create a position"
    : !selectedAsset
      ? (inputAssets.some((item) => isSolInputBlocked(item.kind)) && !inputAssets.some((item) => item.eligible)
        ? SOL_INPUT_DISABLED_MESSAGE
        : inputAssets.some((item) => isNativeSolDisabledForPool(item.kind, pair!)) && !inputAssets.some((item) => item.eligible)
          ? SOL_POOL_NATIVE_INPUT_MESSAGE
          : "No eligible SOL, USDC, USDT, or pool token in this wallet")
      : selectedAsset && !selectedAsset.eligible
        ? (selectedAsset.reason || "Selected asset is not eligible")
        : null;
}

/** Why "Open position" is blocked, most serious first: unverified history, a pending swap step, the wallet, the form, then the quote. */
export function openActionBlockedReason(input: {
  swapRecoveryInvalid: boolean; swapRecoveryError: string; cancelPending: boolean; unconfirmedSwap: boolean; openPending: boolean;
  pendingSwap: boolean; connected: boolean; rangePreset: OpenRangePreset; minPrice: string; maxPrice: string; formError: string;
  walletBlockedReason: string | null; quoteLoading: boolean; hasQuote: boolean; fresh: boolean; quoteError: string; parsedAmount: bigint | null;
}): string | null {
  const { swapRecoveryInvalid, swapRecoveryError, cancelPending, unconfirmedSwap, openPending, pendingSwap, connected, rangePreset,
    minPrice, maxPrice, formError, walletBlockedReason, quoteLoading, hasQuote, fresh, quoteError, parsedAmount } = input;
  return swapRecoveryInvalid ? swapRecoveryError
    : cancelPending ? CANCEL_CHECK_PENDING_COPY
      : unconfirmedSwap ? "Check the original SOL swap before opening again"
        : openPending ? "Checking the original open-position transaction before opening again"
          : pendingSwap ? (!connected ? "Connect a wallet to create a position" : rangePreset === "custom" && (!minPrice || !maxPrice) ? formError : null)
            : walletBlockedReason || formError ||
              (quoteLoading && (!hasQuote || !fresh) ? "Fetching quote…"
                : quoteError ? quoteError
                  : parsedAmount === null ? "Enter an amount to get a quote"
                    : !hasQuote ? "Waiting for quote…"
                      : !fresh ? "Quote expired, refreshing…"
                        : null);
}

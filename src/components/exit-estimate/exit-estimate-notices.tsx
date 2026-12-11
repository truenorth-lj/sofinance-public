import { EXIT_PREVIEW_DIRECT_USDC_MESSAGE } from "@sofinance/engine/exit-preview-support";
import { jupiterQuoteError, type Exit } from "./exit-estimate-model";

/** The unsupported note, the automatic-mode status line and the error banner of the exit estimate card. */
export function ExitEstimateNotices({
  exit,
  error,
  busy,
  autoExit,
  nftAccount,
  unsupported,
  waitingText,
}: {
  exit: Exit | null;
  error: string | null;
  busy: boolean;
  autoExit: boolean;
  nftAccount: string | undefined;
  unsupported: boolean;
  waitingText: boolean;
}) {
  return (
    <>
      {unsupported && (
        <p role="status" data-testid="exit-estimate-unsupported" className="mt-5 rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-3 text-sm text-cream/80">
          {exit?.message || EXIT_PREVIEW_DIRECT_USDC_MESSAGE}
        </p>
      )}

      {!unsupported && autoExit && !exit && !error && (
        <p role="status" className="mt-4 flex items-center gap-2 text-sm text-smoke">
          {waitingText || busy || nftAccount ? <span className="h-3 w-3 animate-pulse rounded-full bg-lemon/70" aria-hidden /> : null}
          {waitingText
            ? "Waiting for position accounts…"
            : busy || nftAccount
              ? "Calculating USDC + SOL estimate…"
              : "Automatic estimates need the wallet that holds this position. Connect that wallet, or preview this position manually."}
        </p>
      )}

      {error && (
        <p role="alert" className="mt-5 rounded-2xl border border-lemon/25 bg-lemon/10 px-4 py-3 text-sm text-lemon">
          {jupiterQuoteError(error) ? <span className="block font-semibold">Jupiter quotes unavailable</span> : null}
          {error}
        </p>
      )}
    </>
  );
}

"use client";

import { ExitEstimateHeader } from "./exit-estimate/exit-estimate-header";
import { ExitEstimateNotices } from "./exit-estimate/exit-estimate-notices";
import { ExitEstimateResult } from "./exit-estimate/exit-estimate-result";
import { useExitEstimate } from "./exit-estimate/use-exit-estimate";

/**
 * Read-only "USDC + SOL if you exit now" estimate for one position (a server-side unsigned simulation: it can never be
 * signed or sent).
 *
 * - Manual mode (default): the user presses "Preview exit".
 * - `autoExit`: runs by itself once `nftAccount` (the holder's NFT token account, which spares a rate-limited
 *   on-chain lookup) is known. While the parent is still resolving that account (`nftAccountPending`) it says so, for at
 *   most ACCOUNT_WAIT_MS. If the account is not available (no wallet, wallet does not hold this position, state read
 *   failed) it never spins: it explains why and offers the manual preview, which lets the server look the holder up.
 */
export function PositionExitEstimate({ positionId, nftAccount, nftAccountPending = false, autoExit = false, poolMints, className = "" }: {
  positionId: string;
  /** Pool token mints. A pool that holds USDC directly has no exit estimate yet, so nothing is fetched. */
  poolMints?: readonly string[];
  nftAccount?: string;
  nftAccountPending?: boolean;
  autoExit?: boolean;
  className?: string;
}) {
  const { exit, busy, error, run, cancel, expired, waitingText, manualButton, unsupported, showButton } =
    useExitEstimate({ positionId, nftAccount, nftAccountPending, autoExit, poolMints });

  return (
    <section aria-label="Exit estimates" className={`border-t border-white/10 pt-5 ${className}`}>
      <ExitEstimateHeader
        showButton={showButton}
        busy={busy}
        waitingText={waitingText}
        manualButton={manualButton}
        onRun={() => void run()}
        onCancel={cancel}
      />
      <ExitEstimateNotices
        exit={exit}
        error={error}
        busy={busy}
        autoExit={autoExit}
        nftAccount={nftAccount}
        unsupported={unsupported}
        waitingText={waitingText}
      />
      {exit && !unsupported && <ExitEstimateResult exit={exit} expired={expired} />}
    </section>
  );
}

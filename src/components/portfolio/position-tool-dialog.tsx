import Link from "next/link";
import type { ReactNode } from "react";
import { DOCS_ROUTES } from "@/lib/public-urls";
import { PositionExitEstimate } from "../position-exit-estimate";
import { WithdrawPanel } from "../withdraw-panel";
import { ActionDialog } from "./action-dialog";
import type { RowTool } from "./portfolio-rows";
import type { WithdrawTarget } from "./use-selected-app-state";

/**
 * The tool popup of a Portfolio row (Add, Withdraw, Activity): the selected position's label, "Loading position…"
 * until the selection catches up with the row, then the tool. Add carries the token-risk note.
 */
export function PositionToolDialog({ view, open, onClose, title, selectedKey, targetLabel, aligned, renderTool }: {
  view: RowTool;
  open: boolean;
  onClose: () => void;
  title: string;
  /** The selected position's key, exposed for tests (`data-selected-key`). */
  selectedKey: string;
  /** "SPCX / SPCXx · #abcd…" for the selected position, or null. */
  targetLabel: string | null;
  /** The selection already points at the popup's row. */
  aligned: boolean;
  renderTool: () => ReactNode;
}) {
  return <ActionDialog open={open} onClose={onClose} title={title} testId={`${view}-popup`}
    size={view === "activity" ? "md" : "lg"}>
    <p className="mt-1 text-xs text-smoke" data-testid="popup-target" data-selected-key={selectedKey}>
      {targetLabel}</p>
    {!aligned ? <p role="status" className="mt-4 text-sm text-smoke">Loading position…</p> : renderTool()}
    {view === "deposit" && <p className="mt-4 text-xs leading-5 text-smoke">Different tokens may have issuer, transfer restriction or routing liquidity risks.{" "}
      <Link href={DOCS_ROUTES.risks} className="text-lemon underline underline-offset-2 hover:text-[#fff27f]">Read the Risks docs</Link> before adding liquidity.</p>}
  </ActionDialog>;
}

type ExitEstimateProps = Parameters<typeof PositionExitEstimate>[0];
type ExitEstimateTarget = { positionMint: string; nftAccount: ExitEstimateProps["nftAccount"]; pending: boolean; poolMints: ExitEstimateProps["poolMints"] };

/** The inline Solana source's Withdraw tool: the panel for the shown (live or pinned) position, then its exit estimate. */
export function RaydiumWithdrawTool({ target, exitEstimate, label, outputs, onClose, onBusyChange, onConfirmed }: {
  target: WithdrawTarget | null;
  exitEstimate: ExitEstimateTarget | null;
  label: (mint: string) => string;
  outputs: Parameters<typeof WithdrawPanel>[0]["outputs"];
  onClose: () => void;
  onBusyChange: (busy: boolean) => void;
  onConfirmed: () => void;
}) {
  return <div id="withdraw-view">{target ? <WithdrawPanel key={`${target.wallet}:${target.positionMint}`}
      wallet={target.wallet} positionMint={target.positionMint} mintA={target.mintA} mintB={target.mintB}
      label={label} outputs={outputs} onClose={onClose} onBusyChange={onBusyChange}
      onConfirmed={onConfirmed} />
    : <p className="mt-4 text-sm text-smoke">Connect your wallet and choose a position to withdraw.</p>}
    {target && exitEstimate && exitEstimate.positionMint === target.positionMint && <div data-testid="withdraw-exit-estimate" className="mt-3 rounded-[28px] border border-white/12 bg-char p-5 sm:p-7">
      <PositionExitEstimate key={exitEstimate.positionMint} positionId={exitEstimate.positionMint} nftAccount={exitEstimate.nftAccount}
        nftAccountPending={exitEstimate.pending} autoExit poolMints={exitEstimate.poolMints} className="border-t-0! pt-0!" />
    </div>}
  </div>;
}

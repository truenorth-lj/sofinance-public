/**
 * The transaction-flow state machine every signed transaction on /app shares (open position, compound, the SOL swap
 * step of a two-step open): ask the server to prepare it, wait on the wallet, check the chain when the wallet threw,
 * then broadcast. A flow is busy in any of these stages; closing its window is locked while the wallet window or a
 * send is live ("checking" sends nothing more, so it does not lock).
 *
 * Pure: no React, no I/O. Controllers keep their own stage state and read these definitions.
 */

/** In-flight stages, in the order a transaction moves through them. */
export const TX_FLOW_STAGES = ["preparing", "wallet", "checking", "broadcasting"] as const;
export type TxFlowStage = (typeof TX_FLOW_STAGES)[number];

/** The swap step of a two-step SOL open runs the same stages, prefixed, plus "swap-pending" while it confirms. */
export type SwapStepStage = `swap-${TxFlowStage}` | "swap-pending";

/** Stages the shared send pipeline reports. "confirming" is shown as broadcasting, "expiring" as checking. */
type TxPipelineStage = "preparing" | "wallet" | "checking" | "expiring" | "confirming";

const IN_FLIGHT: ReadonlySet<string> = new Set<TxFlowStage>(TX_FLOW_STAGES);

export function isTxFlowStage(stage: string | null | undefined): stage is TxFlowStage {
  return stage !== null && stage !== undefined && IN_FLIGHT.has(stage);
}

/** The flow stage shown for a pipeline stage. */
export function txFlowStageOf(stage: TxPipelineStage): TxFlowStage {
  return stage === "confirming" ? "broadcasting" : stage === "expiring" ? "checking" : stage;
}

/** The in-flight stage of either step of a flow (the main transaction or its swap step), or null when none is. */
export function inFlightStage(stage: string | null | undefined): TxFlowStage | null {
  if (isTxFlowStage(stage)) return stage;
  const unprefixed = stage?.startsWith("swap-") ? stage.slice("swap-".length) : null;
  return isTxFlowStage(unprefixed) ? unprefixed : null;
}

/** A transaction of the flow is in flight: a second one must not start. A swap step waiting on its confirmation counts. */
export function txFlowBusy(stage: string | null | undefined): boolean {
  return inFlightStage(stage) !== null || stage === "swap-pending";
}

/** The wallet window or a send is live: closing now would hide the result. Checking after a wallet error sends nothing. */
export function txFlowCloseLocked(stage: string | null | undefined): boolean {
  const current = inFlightStage(stage);
  return current !== null && current !== "checking";
}

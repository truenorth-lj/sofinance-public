import type { ListedPosition } from "@/lib/position-performance-form";
import type { readPositionHistoryRefresh } from "@/lib/position-history-refresh";
import type { PerformanceResponse } from "../position-performance-summary";

/** The user's pick in the position select (or the initial mint), remembered with the wallet it was made under. */
export type PositionChoice = { value: string; wallet: string | null; sharedMint?: string };

/** Result of the wallet's CLMM position scan; `wallet` says which wallet it belongs to. */
export type FetchedPositions = {
  wallet: string;
  positions: ListedPosition[];
  status: "ready" | "error";
};

export type PositionsStatus = "idle" | "loading" | "ready" | "error";

/** A performance read that finished (report null on failure), so the all-stocks overview need not read it again. */
export type PerformanceResultHandler = (
  positionMint: string,
  result: { report: PerformanceResponse | null; error: boolean },
) => void;

/** One loaded performance report, tagged with the lookup context it answers. */
export type LoadedPerformance = { body: PerformanceResponse; context: string };

const DECISION_MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** The listed positions of the connected wallet; empty until that wallet's scan has landed. */
export function listedPositionsOf(
  fetched: FetchedPositions | null,
  connectedAddress: string | undefined,
): ListedPosition[] {
  return fetched && fetched.wallet === connectedAddress ? fetched.positions : [];
}

export function positionsStatusOf(
  fetched: FetchedPositions | null,
  connectedAddress: string | undefined,
): PositionsStatus {
  if (!connectedAddress) return "idle";
  return fetched && fetched.wallet === connectedAddress ? fetched.status : "loading";
}

/**
 * The position mint to read: the user's pick while it still belongs to this wallet (and, embedded, to the shared
 * selection), else the shared selection, else the first listed position.
 */
export function resolvePositionSelection(input: {
  choice: PositionChoice | null;
  connectedAddress: string | undefined;
  embedded: boolean;
  selectedMint: string | undefined;
  listedPositions: readonly ListedPosition[];
}): { choiceIsCurrent: boolean; positionMint: string } {
  const { choice, connectedAddress, embedded, selectedMint, listedPositions } = input;
  const current =
    choice &&
    (choice.wallet === null || choice.wallet === connectedAddress) &&
    (!embedded || choice.sharedMint === selectedMint)
      ? choice
      : null;
  return {
    choiceIsCurrent: current !== null,
    positionMint: current ? current.value : selectedMint ?? listedPositions[0]?.positionMint ?? "",
  };
}

/** Identifies one lookup (position + wallet); a result only shows while its context is still current. */
export function performanceContext(positionMint: string, wallet: string): string {
  return `${positionMint.trim()}:${wallet.trim()}`;
}

/** The trimmed mint when it looks like a base58 address, else undefined. */
export function decisionMintOf(positionMint: string): string | undefined {
  return DECISION_MINT.test(positionMint.trim()) ? positionMint.trim() : undefined;
}

/** Placeholder of the connected-wallet position select, by scan state. */
export function positionSelectPlaceholder(status: PositionsStatus, positionCount: number): string {
  return status === "loading"
    ? "Loading positions…"
    : status === "error"
      ? "Could not load positions — paste a mint"
      : positionCount
        ? "Select a position NFT"
        : "No CLMM positions on this wallet";
}

/** Mirrors a pending history refresh onto the request, so the next read continues the bounded history load. */
export function applyHistoryRefreshParams(
  params: URLSearchParams,
  refresh: ReturnType<typeof readPositionHistoryRefresh>,
): void {
  if (refresh) {
    params.set("refreshHistory", "1");
    if (refresh.signatures.length) params.set("historyAfterSignatures", refresh.signatures.join(","));
    else params.delete("historyAfterSignatures");
  } else {
    params.delete("refreshHistory");
    params.delete("historyAfterSignatures");
  }
}

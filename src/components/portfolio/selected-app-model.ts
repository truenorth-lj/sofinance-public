/**
 * Pure pieces of the Portfolio page (`SelectedApp`): labels, the Add error copy, the selection URL, figure states and
 * session Activity records. No React state and no I/O, so each piece is unit-tested on its own.
 */
import { formatAmount } from "@sofinance/engine/amount";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import { depositInputTokens, dexDescriptors } from "@/lib/dex/client";
import { shortAddress } from "@/lib/format/address";
import type { FiguresState } from "@/lib/portfolio/figures";
import type { recordActivity } from "@/lib/portfolio/session-activity";
import { balanceSymbol } from "@/lib/position-label";
import { AMOUNT_TOO_SMALL_CODE, formatAmountTooSmallMessage, formatSmallLegMovesPriceMessage, SMALL_LEG_MOVES_PRICE_CODE } from "@/lib/selected-amount-error";
import { formatSelectedNoRouteMessage, JUPITER_NO_ROUTE_CODE } from "@/lib/selected-no-route";
import { canonicalPositionLookupKey, positionKey, type PositionSourceId, type UnifiedPosition } from "@/lib/unified-positions/model";
import type { CompoundController } from "../use-compound-controller";
import type { useSelectedController } from "../use-selected-controller";
import type { PortfolioRow, RowTool } from "./portfolio-rows";
import type { usePortfolioFigures } from "./use-portfolio-figures";

type SelectedController = ReturnType<typeof useSelectedController>;
type SelectedState = NonNullable<SelectedController["state"]>;
type WalletAsset = NonNullable<SelectedController["discovery"]>["assets"][number];
type LoadedFigures = NonNullable<ReturnType<typeof usePortfolioFigures>[string]>;
type ActivityInput = Parameters<typeof recordActivity>[0];

/** A mint's label when no metadata names it: SOL, USDC, or the shortened address. */
export const inlineTokenLabel = (mint: string, kind?: "native" | "token") =>
  kind ? balanceSymbol(mint, kind, mint === USDC_MINT ? "USDC" : shortAddress(mint))
    : mint === NATIVE_SOL_MINT ? "SOL" : mint === USDC_MINT ? "USDC" : shortAddress(mint);

/** Position number that tells apart two positions in the same pair (an NFT mint shortened, an EVM token id as-is). */
export const positionNumber = (nativeId: string | number) =>
  `#${String(nativeId).length > 12 ? shortAddress(String(nativeId)) : String(nativeId)}`;

/** The quote's round-trip cost as a percent of the input (two decimals), or null without one. */
export function roundtripCostPercent(quote: SelectedController["quote"]): string | null {
  return quote && typeof quote.roundtripCostInput === "string" && BigInt(quote.requested) > 0n
    ? (Number(quote.roundtripCostInput) / Number(quote.requested) * 100).toFixed(2)
    : null;
}

/** Wallet assets Add cannot take. Same closed set as Meteora, Orca and Byreal: the pool's two tokens, SOL, USDC and USDT. */
export function addUnsupportedMints(state: SelectedState | null, walletAssets: readonly WalletAsset[] | undefined): Set<string> {
  const descriptor = dexDescriptors.descriptorFor("raydium-clmm");
  const allowed = new Set(depositInputTokens(descriptor?.meta.depositInputs ?? { poolTokens: true, extra: [] }, state
    ? { tokenA: { id: state.mintA, symbol: "", decimals: state.decimalsA }, tokenB: { id: state.mintB, symbol: "", decimals: state.decimalsB } }
    : { tokenA: { id: "", symbol: "", decimals: 0 }, tokenB: { id: "", symbol: "", decimals: 0 } }).map((token) => token.id));
  allowed.delete("");
  return new Set((walletAssets ?? []).filter((asset) => !allowed.has(asset.mint)).map((asset) => asset.mint));
}

/** The Add error shown under the form: quote error codes get their specific copy, everything else is shown as is. */
export function addErrorMessage({ controller, inputInSentence, poolLabel }: {
  controller: Pick<SelectedController, "error" | "quoteError" | "quoteErrorCode" | "quoteErrorOutputMint" | "quoteErrorAmount" | "state">;
  inputInSentence: string;
  poolLabel: (mint: string) => string;
}): string {
  const { error, quoteError, quoteErrorCode, quoteErrorOutputMint, quoteErrorAmount, state } = controller;
  const noRouteOutput = quoteErrorOutputMint || state?.mintA || "";
  return quoteErrorCode === JUPITER_NO_ROUTE_CODE && noRouteOutput
    ? formatSelectedNoRouteMessage(inputInSentence, poolLabel(noRouteOutput))
    : quoteErrorCode === AMOUNT_TOO_SMALL_CODE && quoteErrorAmount && quoteErrorOutputMint && state && error === quoteError
      ? formatAmountTooSmallMessage({ input: inputInSentence, minority: poolLabel(quoteErrorOutputMint),
        majority: quoteErrorAmount.majorityMint ? poolLabel(quoteErrorAmount.majorityMint) : undefined,
        minimum: formatAmount(quoteErrorAmount.minimumInput, state.inputDecimals, state.inputDecimals) })
      : quoteErrorCode === SMALL_LEG_MOVES_PRICE_CODE && quoteErrorOutputMint && state && error === quoteError
        ? formatSmallLegMovesPriceMessage({ minority: poolLabel(quoteErrorOutputMint),
          majority: poolLabel(quoteErrorOutputMint === state.mintA ? state.mintB : state.mintA) })
        : error;
}

/** The selection kept in the URL (`?position=`, plus `view=performance` for a detail). No operation runs from a URL. */
export function positionUrl(href: string, key: string, view?: "performance"): URL {
  const url = new URL(href);
  url.searchParams.delete("mint"); url.searchParams.delete("positionMint");
  url.searchParams.set("position", key);
  if (view) url.searchParams.set("view", view); else url.searchParams.delete("view");
  return url;
}

/** A row's report state for the totals: loading until read, then failed or ready. */
export function figuresStateOf(loaded: LoadedFigures | undefined): FiguresState {
  return !loaded ? { status: "loading" } : loaded.status === "failed" ? { status: "failed" }
    : { status: "ready", figures: loaded.figures, historyStatus: loaded.historyStatus, retained: loaded.retained };
}

/** The tool popup's title; a Withdraw that closes the position reads "Close position". */
export function toolPopupTitle(view: RowTool, row: PortfolioRow | undefined): string {
  return view === "deposit" ? "Add to position"
    : view === "withdraw" ? row?.actions.some((action) => action.tool === "withdraw" && action.label === "Close") ? "Close position" : "Withdraw"
      : "Activity";
}

/**
 * Compound all's checklist title: the pair ("SPCX / SPCXx"), not the row's stock ticker and never the raw key. Looks
 * the row up under the shared canonical key, so Orca/Byreal checklist keys spelled differently still match.
 */
export function compoundAllChecklistLabel(key: string, rows: ReadonlyMap<string, PortfolioRow>, positions: readonly UnifiedPosition[],
  pairOf: (item: UnifiedPosition) => string): { title: string; subtitle?: string } {
  const lookup = canonicalPositionLookupKey(key);
  const row = rows.get(lookup) ?? rows.get(key)
    ?? [...new Set(rows.values())].find((candidate) => canonicalPositionLookupKey(candidate.item.key, candidate.item) === lookup
      || (!key.includes(":") && candidate.item.nativeId === key));
  const item = row?.item ?? positions.find((candidate) => canonicalPositionLookupKey(candidate.key, candidate) === lookup
    || (!key.includes(":") && candidate.nativeId === key));
  if (!item) return { title: key };
  const pair = item.tokenA.id || item.tokenB.id ? pairOf(item) : "";
  return { title: pair || row?.title || key, subtitle: positionNumber(item.nativeId) };
}

/** Index each row under its own key and under the shared canonical key (Compound all finds Orca/Byreal rows by either). */
export function indexPortfolioRows(entries: readonly (readonly [string, PortfolioRow])[]): Map<string, PortfolioRow> {
  const rows = new Map<string, PortfolioRow>();
  for (const [key, row] of entries) {
    rows.set(key, row);
    rows.set(canonicalPositionLookupKey(key, row.item), row);
  }
  return rows;
}

/** Session Activity entry for a signed Add. */
export function addActivity(source: PositionSourceId, attempt: NonNullable<SelectedController["attempt"]>,
  attemptStatus: SelectedController["attemptStatus"], error: SelectedController["error"]): ActivityInput {
  const status = attemptStatus === "success" ? "success" : attemptStatus === "failed" || attemptStatus === "expired" ? "failed" : "pending";
  return { id: `add:${attempt.signature}`, positionKey: positionKey(source, attempt.positionMint), signature: attempt.signature,
    status, title: status === "success" ? "Liquidity added" : status === "failed" ? "Add did not complete" : "Add confirming", detail: status === "failed" ? error || undefined : undefined };
}

/** Session Activity entries for a cleanup batch's sent transactions. */
export function cleanupActivities(source: PositionSourceId, batch: NonNullable<CompoundController["cleanupBatch"]>, positionMint: string): ActivityInput[] {
  return batch.transactions.flatMap((tx) => {
    if (tx.unsent || !tx.signature) return [];
    const status = tx.status === "success" ? "success" : tx.status === "pending" ? "pending" : "failed";
    return [{ id: `cleanup:${tx.signature}`, positionKey: positionKey(source, positionMint), signature: tx.signature,
      status, title: status === "success" ? "Harvest accounts cleaned" : status === "pending" ? "Cleanup confirming" : "Cleanup did not complete" }];
  });
}

/** Signatures the Raydium controller already holds for a position (its compound, compound-cleanup and cleanup batch). */
export function raydiumSavedSignatures(compound: Pick<CompoundController, "attempt" | "cleanup" | "cleanupBatch">): string[] {
  return [...(compound.attempt ? [compound.attempt.signature] : []), ...(compound.cleanup?.compoundSignature ? [compound.cleanup.compoundSignature] : []),
    ...(compound.cleanupBatch?.transactions.filter((tx) => !tx.unsent && tx.signature).map((tx) => tx.signature) ?? [])];
}

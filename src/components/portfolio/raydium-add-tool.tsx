import { addPositionRefLabel, type DexAddUi } from "@/lib/dex/client";
import { addWalletPreviewSplit } from "@/lib/add-wallet-preview";
import { AddLiquiditySection, addAvailableText } from "../add-liquidity-section";
import { raydiumAddPreview } from "../add-liquidity-preview";
import type { useSelectedController } from "../use-selected-controller";

type SelectedController = ReturnType<typeof useSelectedController>;
type SectionProps = Parameters<typeof AddLiquiditySection>[0];

/**
 * The inline Solana source's Add tool: the shared Add section fed by the selected-position controller. Form state,
 * quote and attempt come from `controller`; the page passes what it derives across tools (busy, labels, copy).
 */
export function RaydiumAddTool({ controller, addUi, positionCosigner, assetOptions, unsupportedMints, selectedAsset, metadata, busy, inputLabel,
  actionDisabled, actionLoading, buttonLabel, onPrimaryAction, addStatus, displayError, totalCostPercent, poolLabel, visibleAttempt, onOpenStatus }: {
  controller: SelectedController;
  addUi: DexAddUi | null;
  positionCosigner: Parameters<typeof addPositionRefLabel>[0];
  assetOptions: SectionProps["assetOptions"];
  unsupportedMints: SectionProps["unsupportedMints"];
  selectedAsset: SectionProps["selectedAsset"];
  metadata: SectionProps["metadata"];
  busy: boolean;
  inputLabel: string;
  actionDisabled: boolean;
  actionLoading: boolean;
  buttonLabel: string;
  onPrimaryAction: () => void;
  addStatus: SectionProps["addStatus"];
  displayError: SectionProps["displayError"];
  totalCostPercent: string | null;
  poolLabel: (mint: string) => string;
  /** The Add attempt of the connected wallet, if any. */
  visibleAttempt: SelectedController["attempt"];
  onOpenStatus: () => void;
}) {
  const { state, amount, tolerancePercent, quote, fresh, calculating, now, result, attempt, attemptStatus, connected, connectionError,
    showQuoteRecalculate, reprepare, chooseAsset, changeAmount, fillMax, changeTolerance, retryCalculation } = controller;
  const buttonClass = `inline-flex w-full items-center justify-center gap-2 rounded-full bg-lemon px-5 py-4 text-sm font-semibold text-ink transition-colors hover:bg-[#fff27f] ${actionLoading ? "cursor-wait disabled:opacity-100" : "disabled:cursor-not-allowed disabled:opacity-40"}`;
  return <AddLiquiditySection
    hidden={false}
    description={<>Choose an asset from your wallet. We swap it into the pool tokens as needed, then add liquidity to the existing LP position selected above in one transaction. Your position keeps its current price range.</>}
    assetOptions={assetOptions}
    unsupportedMints={unsupportedMints}
    selectedAsset={selectedAsset}
    metadata={metadata}
    busy={busy}
    onSelectAsset={chooseAsset}
    inputUsdPerRawUnit={state?.displayPricing?.usdPerRawUnitInput}
    amount={amount}
    onChangeAmount={changeAmount}
    onFillMax={fillMax}
    inputLabel={inputLabel}
    amountDisabled={busy || !state}
    availableText={state ? addAvailableText(state.inputBalance, state.inputDecimals) : null}
    priceTolerance={addUi?.priceTolerance ? { ...addUi.priceTolerance, percent: tolerancePercent, onChange: changeTolerance } : null}
    fixedSlippage={addUi?.fixedSwapSlippage ?? null}
    walletSplit={!quote || !fresh || calculating || quote.requiredA === undefined || quote.requiredB === undefined || quote.dustA === undefined || quote.dustB === undefined
      ? null
      : addWalletPreviewSplit({ requiredA: quote.requiredA, requiredB: quote.requiredB, dustA: quote.dustA, dustB: quote.dustB, decimalsA: quote.decimalsA, decimalsB: quote.decimalsB }, state?.displayPricing)}
    actionDisabled={actionDisabled}
    actionLoading={actionLoading}
    buttonClass={buttonClass}
    buttonLabel={buttonLabel}
    onPrimaryAction={onPrimaryAction}
    addStatus={addStatus}
    connected={connected}
    connectionError={connectionError || ""}
    displayError={displayError}
    showQuoteRecalculate={showQuoteRecalculate}
    onRetryCalculation={retryCalculation}
    reprepare={Boolean(reprepare)}
    preview={raydiumAddPreview({
      calculating, quote, fresh, now, result, totalCostPercent, inputLabel,
      poolA: state ? poolLabel(state.mintA) : "Pool A",
      poolB: state ? poolLabel(state.mintB) : "Pool B",
      slippage: addUi?.fixedSwapSlippage,
    })}
    showTransactionCard={Boolean(attempt || result?.simulated)}
    attempt={attempt}
    positionRefLabel={addPositionRefLabel(positionCosigner)}
    visibleAttempt={visibleAttempt}
    attemptStatus={attemptStatus || ""}
    onOpenStatus={onOpenStatus}
  />;
}

"use client";
import "@/lib/engine-host";
import { notEnoughBalanceMessage } from "@sofinance/engine/balance-message";

import { useLayoutEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { ReclaimRentButton } from "./reclaim-rent/reclaim-rent-button";
import { assetMetadata, assetSymbol } from "./token-picker";
import { resolveNftAccountLookup } from "@/lib/exit-account-lookup";
import { useTokenMetadata } from "./use-token-metadata";
import { useSelectedController } from "./use-selected-controller";
import { useWalletConnection } from "./wallet-connection";
import { TransactionStatusDialog } from "./transaction-status-dialog";
import { useCompoundController } from "./use-compound-controller";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { UnavailableTool } from "./unified-positions/unavailable-tool";
import { ActivityList } from "./portfolio/activity-list";
import { usePositionOpLock } from "./unified-positions/position-op-lock";
import { useInlinePositionSelection } from "./use-inline-position-selection";
import { raydiumPositionSource as positionSource } from "@/lib/unified-positions/sources/raydium";
import type { PortfolioView } from "@/lib/unified-positions/url";
import { capabilitiesFor, parsePositionKey, positionKey, positionKeysEqual, toolUnavailableReason, type SourceCapabilities, type ToolId, type UnifiedPosition } from "@/lib/unified-positions/model";
import { groupPositions, isClosed } from "@/lib/unified-positions/rows";
import type { ExternalPositions } from "./unified-positions/external-positions";
import { useOptionalEvmWalletConnection } from "./evm-wallet-connection";
import { useRegistryPositions } from "./unified-positions/registry-positions";
import { RegistryPositionTool, RegistryRowCompound, type ToolBalance } from "./unified-positions/registry-tools";
import { RaydiumActivityRecords, RaydiumRowCompound } from "./compound-panel";
import { sentenceBalanceLabel, tokenSymbol } from "@/lib/position-label";
import { shortAddress as short } from "@/lib/format/address";
import { PortfolioSummary, PortfolioHistoryStatus } from "./portfolio/portfolio-summary";
import { CompoundAllDialog } from "./compound-all/compound-all-dialog";
import { compoundAllRows, unclaimedFeesRawFor } from "@/lib/compound-all/eligible-rows";
import { dexDescriptors } from "@/lib/dex/client";
import { PortfolioPositionList, rowActions, type PortfolioRow, type RowTool } from "./portfolio/portfolio-rows";
import { usePortfolioFigures } from "./portfolio/use-portfolio-figures";
import { cumulativeFeesUpdating as cumulativeFeesUpdatingOf, portfolioTotals, type PositionFigures } from "@/lib/portfolio/figures";
import { usePoolMetrics } from "@/lib/position-health/use-pool-metrics";
import { getPositionHealthHint } from "@/lib/position-health/portfolio-integration";
import { suggestionPoolAddress, useRangeSuggestionData } from "@/lib/position-health/use-range-suggestion-data";
import { AllPositionsSection } from "./portfolio/all-positions-section";
import { PositionDetailDialog } from "./portfolio/position-detail-dialog";
import { PositionToolDialog, RaydiumWithdrawTool } from "./portfolio/position-tool-dialog";
import { RaydiumAddTool } from "./portfolio/raydium-add-tool";
import { addErrorMessage, addUnsupportedMints, compoundAllChecklistLabel, figuresStateOf, indexPortfolioRows, inlineTokenLabel, positionNumber,
  positionUrl, raydiumSavedSignatures, roundtripCostPercent, toolPopupTitle } from "./portfolio/selected-app-model";
import { useLinkedInlinePosition, usePerformanceViewEvent, useSelectedCompoundAll, useSessionActivityRecords, useStatusDialog,
  useWithdrawPin } from "./portfolio/use-selected-app-state";

/**
 * The Portfolio page (/app): every chain's positions in one list, with each row's tools in a popup and its Performance
 * detail. This component composes; the pieces live in ./portfolio: `selected-app-model` (pure labels, copy, URL,
 * Activity records), `use-selected-app-state` (Withdraw pin, deep link, status dialog, Activity, Compound all) and the
 * view pieces (`AllPositionsSection`, `PositionToolDialog`, `RaydiumAddTool`, `RaydiumWithdrawTool`,
 * `PositionDetailDialog`).
 */
export function SelectedApp({ initialView = "portfolio", initialMint: initialMintProp = "", initialWallet = "", previewPoolId = "", initialPositionKey: initialKeyProp = "", initialCompoundAll = false, initialAdd = false, external, onRescan }: {
  /** `performance`: a Performance link (`?view=performance`, /app/position-performance) opens its position's detail. */
  initialView?: PortfolioView | "compound" | "deposit" | "withdraw";
  initialMint?: string;
  initialWallet?: string;
  previewPoolId?: string;
  /** `?position=<key>` (any source). A key of the inline Solana source selects through `initialMint`, as before. */
  initialPositionKey?: string;
  /** `?compoundAll=1`: open the existing Compound all dialog once positions have loaded. Does not start a run. */
  initialCompoundAll?: boolean;
  /** `?add=1` with `?position=`: open the existing Add liquidity popup for that position. Does not sign. */
  initialAdd?: boolean;
  /** Other chains' positions, in All positions under their own chain group (`/app`: Robinhood Chain). */
  external?: ExternalPositions;
  /** Called by "Refresh" alongside the Solana rescan, so the other chains' positions in All positions rescan too. */
  onRescan?: () => void;
} = {}) {
  // The inline (scanned) Solana source keeps its `?mint=` path; every other source's key selects through All positions.
  const linkedKey = parsePositionKey(initialKeyProp);
  const linksInline = linkedKey?.source === positionSource.id;
  const initialMint = linksInline ? linkedKey.nativeId : initialMintProp;
  const initialPositionKey = linksInline ? "" : initialKeyProp;
  // One popup at a time. A close hides it, not its flow: panels keep their transaction state until another target opens.
  const [popup, setPopup] = useState<{ key: string; view: RowTool; open: boolean } | null>(null);
  // A position's Performance detail (the row click). Separate from the tool popup: it reads only, so it never moves the
  // selection or replaces a tool popup whose transaction is still running. `""`: a pool-only link (`?pool=`).
  const [detail, setDetail] = useState<string | null>(null);
  const controller = useSelectedController();
  const walletConnection = useWalletConnection();
  const { restoring, restoreStalled } = walletConnection;
  const { wallet, connected, connect, disconnect, discovery, selection, state, attempt, attemptStatus, error,
    busy: addBusy, retryAdd, calculating, quote, status, insufficientInput, actionLabel, actionDisabled: addDisabled, primaryAction: addAction,
    choosePosition, refreshDiscovery, refreshState, loadingDiscovery, loadingState, stateError, discoveryError } = controller;
  // My positions from DEXes served through the registry (PR5): every Solana-wallet DEX except the inline source above.
  const [registryRefresh, setRegistryRefresh] = useState(0);
  // A confirmed operation or Refresh re-reads one aggregate of all Portfolio numbers.
  const [reportsRefresh, setReportsRefresh] = useState(0);
  const refreshReports = () => setReportsRefresh((value) => value + 1);
  const registry = useRegistryPositions({ owner: connected ? wallet || null : null, signer: "solana-wallet", exclude: [positionSource.id], refresh: registryRefresh });
  const evmWallet = useOptionalEvmWalletConnection();
  const evmRegistry = useRegistryPositions({ owner: evmWallet?.wallet?.address ?? null, signer: "evm-wallet", exclude: ["uniswap-v4-rhc"], refresh: registryRefresh });
  const addDescriptor = dexDescriptors.descriptorFor(positionSource.id);
  const addUi = addDescriptor?.meta.addUi ?? null;
  // Pool metrics for health checks (from /api/rwa-pairs)
  const poolMetrics = usePoolMetrics();
  const totalCostPercent = roundtripCostPercent(quote);
  // Read-only picks survive missing Add inputs, but never survive a wallet commit or removal.
  // Reconcile the controller before exposing any operation target, including the render before effects run.
  const { ownedPick, inlineMint, selectionAligned, setInlinePick } = useInlinePositionSelection({
    wallet, connected, discovery, selection, initialMint,
  });
  const pickPosition = (positionMint: string) => { setInlinePick({ wallet: wallet || "", mint: positionMint }); choosePosition(positionMint); };
  const { withdrawBusy, onWithdrawBusy, liveWithdraw, shownWithdraw } = useWithdrawPin({ selectionAligned, state, wallet, selectedPositionMint: selection?.positionMint });
  const compound = useCompoundController({ wallet: wallet || undefined, positionMint: selectionAligned ? selection?.positionMint : undefined,
    // Selection alignment gates positionMint above, not wallet-wide leftover recovery.
    externalBlocked: addBusy || withdrawBusy,
    // A confirmed compound changed this position's fees and value: read its Portfolio numbers again.
    onConfirmed: () => {
      void refreshState();
      refreshReports();
    } });
  const compoundAll = useSelectedCompoundAll({ wallet, connected, walletConnection, compound, evm: evmWallet,
    onEnded: () => { setRegistryRefresh((value) => value + 1); void refreshDiscovery(); refreshReports(); } });
  const busy = addBusy || compound.busy || withdrawBusy || compoundAll.running;
  useLayoutEffect(() => {
    if (!busy && ownedPick && selection && selection.positionMint !== ownedPick.mint) choosePosition(ownedPick.mint);
  }, [busy, ownedPick, selection, choosePosition]);
  const actionDisabled = connected && (!selectionAligned || addDisabled || compound.busy || withdrawBusy);
  const actionLoading = connected && (busy || calculating);
  const buttonLabel = !connected ? "Connect wallet" : compound.busy ? "Another operation in progress…" :
    calculating ? "Estimating liquidity…" : actionLabel;
  const primaryAction = () => { if (!connected) { connect(); return; } if (selectionAligned && !busy) addAction(); };
  const metadataMints = [
    ...(discovery?.assets.map((asset) => asset.mint) || []),
    ...(discovery?.positions.flatMap((item) => [item.mintA, item.mintB]) || []),
    ...(state ? [state.mintA, state.mintB] : []),
    ...registry.positions.flatMap((item) => [item.tokenA.id, item.tokenB.id]),
    ...evmRegistry.positions.flatMap((item) => [item.tokenA.id, item.tokenB.id]),
  ];
  const metadata = useTokenMetadata(metadataMints);
  const walletBalances: Record<string, ToolBalance> = Object.fromEntries((discovery?.assets ?? []).map((asset) => [asset.mint, { balance: asset.balance, decimals: asset.decimals }]));
  const [statusDialogOpen, setStatusDialogOpen] = useStatusDialog(wallet);
  // Old operation links land on Portfolio without starting anything. A Performance deep link opens its position detail.
  const activeView: ToolId = popup && popup.view !== "activity" ? popup.view : "deposit";
  useLinkedInlinePosition({ wallet, initialMint, discovery, selection, choosePosition });
  // The exit estimate lives in the Withdraw tool: it reads the selected (held) position, not the Performance deep link.
  const exitTargetMint = !withdrawBusy && liveWithdraw ? liveWithdraw.positionMint : "";
  const nftAccountLookup = resolveNftAccountLookup({ connected, targetMint: exitTargetMint, discovery, state,
    loadingDiscovery, loadingState, hasError: Boolean(stateError) });
  const exitEstimate = exitTargetMint && liveWithdraw ? { positionMint: exitTargetMint, nftAccount: nftAccountLookup.account,
    pending: nftAccountLookup.pending, poolMints: [liveWithdraw.mintA, liveWithdraw.mintB] as const } : null;
  const visibleAttempt = attempt?.wallet === wallet ? attempt : null;
  const selectedAsset = discovery?.assets.find((asset) => asset.kind === selection?.inputKind && asset.mint === selection?.inputMint);
  const inputLabel = selectedAsset ? assetSymbol(selectedAsset, assetMetadata(selectedAsset, metadata)) : "Input asset";
  const inputInSentence = sentenceBalanceLabel(inputLabel);
  const addStatus = compound.busy ? "A compound or recovery operation is in progress."
    : insufficientInput && selectedAsset ? notEnoughBalanceMessage({ ...insufficientInput, symbol: inputInSentence }) : status;
  // Positions are read through the Raydium position source (unified-positions PR-A); same list and order as the scan.
  const solanaPositions = positionSource.fromDiscovery(discovery);
  const positionOptions = solanaPositions.map((position) => position.native);
  // One entry for every chain (unified positions). Tools and header come from the selected position's source.
  // "Other" positions are everything not read by the inline scan: registry DEXes on Solana and the other chain's binding.
  const externalPositions = external?.positions ?? [];
  const otherPositions: UnifiedPosition[] = [...(connected ? registry.positions : []), ...evmRegistry.positions, ...externalPositions];
  const allPositions: UnifiedPosition[] = [...(connected ? solanaPositions : []), ...otherPositions];
  // A registry DEX only names the sources ("Raydium CLMM · …") once it returned a position: with none, the Solana
  // options read exactly as on a Raydium-only page.
  const registryListed = registry.sourceIds.filter((id) => registry.positions.some((item) => item.source === id));
  const groups = groupPositions(allPositions, { solana: [positionSource.id, ...registryListed], ...(external ? { [external.chain]: external.sourceIds } : {}) });
  const [otherKey, setOtherKey] = useState(initialPositionKey);
  const solanaEmpty = !connected || (discovery !== null && !loadingDiscovery && positionOptions.length === 0);
  // A picked (or linked) non-inline position; without one, the first of them when the inline scan has none.
  const otherSelected = otherPositions.find((item) => positionKeysEqual(item.key, otherKey) || item.key === otherKey)
    ?? (!otherKey && solanaEmpty && !initialMint ? otherPositions[0] ?? null : null);
  const otherBinding = otherSelected && registry.owns(otherSelected)
    ? {
      // Keyed by the position only: the cross-op lock is per position and must not depend on the open tab (PM review of #289).
      tool: (item: UnifiedPosition, view: ToolId) => <RegistryPositionTool key={item.key} position={item} descriptor={registry.descriptor(item)!}
        capabilities={registry.capabilities(item)!} view={view} balances={walletBalances} assets={discovery?.assets ?? []} metadata={metadata}
        symbolOf={(token) => tokenSymbol(token.id, metadata, token.symbol)}
        onConfirmed={() => { setOtherKey(item.key); setRegistryRefresh((value) => value + 1); void refreshDiscovery(); refreshReports(); }}
        showStockPerformance={false} />,
      capabilities: registry.capabilities(otherSelected)! }
    : otherSelected && external ? { tool: external.tool, capabilities: capabilitiesFor(external.source, otherSelected) }
      : null;
  const selectedSolana = solanaPositions.find((item) => item.nativeId === inlineMint) ?? null;
  const capabilities = otherSelected && otherBinding ? otherBinding.capabilities : capabilitiesFor(positionSource, selectedSolana);
  const unavailableReason = toolUnavailableReason(capabilities, activeView);
  const selectedKey = otherSelected?.key ?? (inlineMint ? positionKey(positionSource.id, inlineMint) : "");
  // Keep selection in the URL; only Performance deep-links auto-open a popup on reload. No operation runs from a URL.
  const writeUrl = (key: string, view?: "performance") => {
    if (!key || typeof window === "undefined") return;
    window.history.replaceState(window.history.state, "", positionUrl(window.location.href, key, view));
  };
  // Opening a popup on the position already selected keeps its Add inputs and quote.
  const selectItem = (item: UnifiedPosition) => {
    if (item.key === selectedKey) return;
    if (item.source !== positionSource.id) { setOtherKey(item.key); return; }
    setOtherKey("");
    // Already the controller's selection (its pick not owned yet, e.g. right after a reload): own it without re-choosing.
    if (selection?.positionMint === item.nativeId) setInlinePick({ wallet: wallet || "", mint: item.nativeId });
    else pickPosition(item.nativeId);
  };
  const closePopup = () => {
    setPopup((current) => current ? { ...current, open: false } : null);
    if (selectedKey) writeUrl(selectedKey);
  };
  const anyBusy = busy || Boolean(external?.busy);
  const assetOptions = discovery?.assets || [];
  const walletAssets = discovery?.assets;
  const addUnsupported = useMemo(() => addUnsupportedMints(state, walletAssets), [state, walletAssets]);
  const poolLabel = (mint: string) => {
    const asset = assetOptions.find((item) => item.mint === mint);
    return asset ? assetSymbol(asset, assetMetadata(asset, metadata)) : metadata[mint]?.symbol || inlineTokenLabel(mint);
  };
  const displayError = addErrorMessage({ controller, inputInSentence, poolLabel });
  const figureKeys = !connected || !wallet ? [] : [
    ...solanaPositions.filter((item) => !isClosed(item)).map((item) => item.key),
    ...registry.positions.filter((item) => !isClosed(item) && registry.capabilities(item)?.performance.supported).map((item) => item.key),
  ];
  const figures = usePortfolioFigures(connected ? wallet || null : null, figureKeys, {
    refresh: reportsRefresh, paused: loadingDiscovery || (!discovery && !stateError && !discoveryError) || Boolean(registry.loading),
  });
  const reportedKeys = new Set(figureKeys);
  const capabilitiesOf = (item: UnifiedPosition): SourceCapabilities => item.source === positionSource.id ? capabilitiesFor(positionSource, item)
    : registry.owns(item) ? registry.capabilities(item)! : capabilitiesFor(external!.source, item);
  const figuresOf = (item: UnifiedPosition): PositionFigures | null => {
    if (!reportedKeys.has(item.key)) return external && item.chain === external.chain ? external.figures?.(item) ?? null : null;
    const loaded = figures[item.key];
    return loaded && loaded.status !== "failed" ? loaded.figures : null;
  };
  const figuresState = (item: UnifiedPosition) => figuresStateOf(figures[item.key]);
  const portfolio = portfolioTotals(allPositions.filter((item) => !isClosed(item) && reportedKeys.has(item.key)).map(figuresState), allPositions.filter((item) => !isClosed(item) && !reportedKeys.has(item.key)).map((item) => figuresOf(item)?.valueUsd ?? null));
  // One "Refresh" (was "Rescan wallet" + "Reload fees"): the Solana scan, the selected position's on-chain state and fees, the
  // registry DEXes and, on /app, the Robinhood Chain scan via the parent's refresh counter.
  const refreshAll = () => {
    if (wallet) {
      void refreshDiscovery(); setRegistryRefresh((value) => value + 1); refreshReports();
      if (selectionAligned && selection?.positionMint) { void refreshState(); void compound.refreshState(); }
    }
    onRescan?.();
  };
  const selectedItem = otherSelected ?? selectedSolana;
  // The selected panel's flow stays mounted after closing. A different target is blocked while any transaction runs.
  const popupRegistryLock = usePositionOpLock(popup?.key ?? "");
  const popupBusy = anyBusy || popupRegistryLock.busy || popupRegistryLock.cancelPending;
  const popupTarget = popup && allPositions.find((item) => item.key === popup.key);
  const popupAligned = Boolean(popupTarget && popup.key === selectedKey);
  const loadingPositions = connected && (loadingDiscovery || !discovery) && !stateError && !discoveryError;
  const showEmpty = !allPositions.length && !loadingPositions && !registry.loadingNames.length && !discoveryError;
  // Portfolio rows (every tool's list). On Performance, stock positions are covered by the overview above them.
  const sourceName = (item: UnifiedPosition) => item.source === positionSource.id ? positionSource.displayName
    : registry.owns(item) ? registry.optionSource(item, metadata).displayName : external?.source.displayName ?? "";
  const pairOf = (item: UnifiedPosition) => `${tokenSymbol(item.tokenA.id, metadata, item.tokenA.symbol || poolLabel(item.tokenA.id))} / ${tokenSymbol(item.tokenB.id, metadata, item.tokenB.symbol || poolLabel(item.tokenB.id))}`;
  // Compound's flow lives with its row (the existing controller for Raydium; usePositionTx for a registry DEX).
  const rowCompound = (item: UnifiedPosition): PortfolioRow["compound"] => {
    if (isClosed(item)) return undefined;
    if (item.source === positionSource.id) return function raydiumRowCompound(slot) { return <RaydiumRowCompound controller={compound}
      positionMint={item.nativeId} positionKey={item.key} slot={slot} tokenLabel={poolLabel} />; };
    const descriptor = registry.owns(item) ? registry.descriptor(item) : null;
    if (!descriptor || !registry.capabilities(item)?.compound.supported) return undefined;
    return function registryRowCompound(slot) { return <RegistryRowCompound position={item} descriptor={descriptor} slot={slot}
      symbolOf={(token) => tokenSymbol(token.id, metadata, token.symbol)}
      onConfirmed={() => { setRegistryRefresh((value) => value + 1); void refreshDiscovery(); refreshReports(); }} />; };
  };
  // 30-day closes and the saved range-APR payload for each out-of-range pool: they make the suggested range history-based.
  const suggestionData = useRangeSuggestionData(allPositions, poolMetrics);
  const portfolioRows = indexPortfolioRows(groups.flatMap((group) => group.positions.map((item): [string, PortfolioRow] => {
    const rowFigures = figuresOf(item);
    const id = positionNumber(item.nativeId);
    const pair = item.tokenA.id || item.tokenB.id ? pairOf(item) : "";
    const title = rowFigures?.stock ?? (pair || `Position ${id}`);
    // A store outage is "temporarily unavailable", even if a last complete cumulative fee is still shown: never "Updating".
    const historyError = Boolean(figures[item.key]?.historyError);
    const cumulativeFeesUnavailable = reportedKeys.has(item.key) && historyError && rowFigures?.cumulativeFeesUsd === null;
    const cumulativeFeesUpdating = !historyError && reportedKeys.has(item.key) && cumulativeFeesUpdatingOf(figuresState(item));
    // Position health check (out of range, dead pool, etc.)
    const healthHint = isClosed(item) ? null : getPositionHealthHint(item, poolMetrics, suggestionData.get(suggestionPoolAddress(item)));
    return [item.key, { item, figures: rowFigures, title,
      subtitle: [title !== pair ? pair : null, group.showSourceName ? sourceName(item) : null, title.endsWith(id) ? null : id].filter(Boolean).join(" · "),
      actions: rowActions(capabilitiesOf(item), isClosed(item), { activity: item.source === positionSource.id || registry.owns(item) }), compound: rowCompound(item),
      busy: selectedKey === item.key ? addBusy ? { tool: "deposit", label: "Adding…" } : withdrawBusy ? { tool: "withdraw", label: "Withdrawing…" } : undefined : undefined,
      cumulativeFeesUpdating, cumulativeFeesUnavailable, healthHint }];
  })));
  // Compound all lists the positions that still have fees, as of when it opens (PM review of #535).
  const compoundAllInputs = compoundAllRows(allPositions.map((item) => ({ position: item, compoundSupported: capabilitiesOf(item).compound.supported,
    unclaimedFeesUsd: figuresOf(item)?.unclaimedFeesUsd ?? null, unclaimedFeesRaw: unclaimedFeesRawFor(item.holdings, figures[item.key]?.unclaimedFeesRaw) })),
  (dex) => dexDescriptors.descriptorFor(dex));
  const openTool = (key: string, view: RowTool) => {
    const found = allPositions.find((item) => item.key === key || positionKeysEqual(item.key, key));
    if (!found) return;
    // Reopening the running operation is always safe; changing a target while a money flow runs is not.
    if (popupBusy && (popup?.key !== found.key || popup.view !== view)) return;
    selectItem(found);
    setPopup({ key: found.key, view, open: true });
    writeUrl(found.key);
  };
  const [compoundAllLinked, setCompoundAllLinked] = useState(false);
  const figuresSettled = figureKeys.length === 0 || figureKeys.every((key) => Boolean(figures[key]));
  // `?compoundAll=1` opens the existing Compound all dialog once, the same way `?view=performance` opens a detail.
  if (!compoundAllLinked && initialCompoundAll && connected && !loadingPositions && !registry.loading && figuresSettled) {
    setCompoundAllLinked(true);
    compoundAll.openWith(compoundAllInputs);
  }
  const [addLinked, setAddLinked] = useState(false);
  // `?add=1` opens the existing Add liquidity popup for the linked (or first active) position.
  if (!addLinked && initialAdd && connected && !loadingPositions && !registry.loading) {
    const linkedAdd = (initialPositionKey || (initialMint ? positionKey(positionSource.id, initialMint) : ""))
      || allPositions.find((item) => !isClosed(item))?.key
      || "";
    const found = linkedAdd ? allPositions.find((item) => item.key === linkedAdd || positionKeysEqual(item.key, linkedAdd)) : undefined;
    if (found && !isClosed(found)) {
      setAddLinked(true);
      openTool(found.key, "deposit");
    } else if (discovery !== null) {
      setAddLinked(true);
    }
  }
  const openDetail = (key: string) => { setDetail(key); writeUrl(key, "performance"); };
  const closeDetail = () => { setDetail(null); if (detail) writeUrl(detail); };
  // /app/position-performance and ?view=performance land on Portfolio; a position (or pool) link opens its detail once.
  const [autoOpened, setAutoOpened] = useState(false);
  if (!autoOpened && initialView === "performance") {
    const linked = initialPositionKey ? allPositions.find((item) => positionKeysEqual(item.key, initialPositionKey) || item.key === initialPositionKey)?.key
      : initialMint ? positionKey(positionSource.id, initialMint) : previewPoolId ? "" : undefined;
    if (linked !== undefined) { setAutoOpened(true); setDetail(linked); }
  }
  usePerformanceViewEvent(detail);
  useSessionActivityRecords({ source: positionSource.id, visibleAttempt, attemptStatus, error, compound });
  const popupIsPanel = popup && popup.view !== "compound";
  const detailItem = detail ? allPositions.find((item) => item.key === detail || positionKeysEqual(item.key, detail)) ?? null : null;
  const detailParsed = detail ? parsePositionKey(detail) : null;
  // The inline Solana source's detail reads by its mint, held or not (a shared link shows public data).
  const detailMint = detail === "" ? "" : detailParsed?.source === positionSource.id ? detailParsed.nativeId : null;
  const detailForeign = Boolean(detailMint) && connected && discovery !== null && !loadingDiscovery
    && !discovery.positions.some((position) => position.positionMint === detailMint);
  const detailRow = detailItem ? portfolioRows.get(detailItem.key) : undefined;
  const detailWithdraw = detailItem && !isClosed(detailItem) && detailRow?.actions.length === 0 ? capabilitiesOf(detailItem).withdraw : null;
  const detailNoActionReason = detailWithdraw && !detailWithdraw.supported ? detailWithdraw.reason : null;
  const detailRegistry = detailItem && registry.owns(detailItem) ? { descriptor: registry.descriptor(detailItem)!, capabilities: registry.capabilities(detailItem)! } : null;
  // A full withdraw closes the position: once the lists have refreshed without it (and nothing is running), its popup
  // closes instead of falling back to another row's "Loading position…" (Orca live test 12/01).
  const popupGone = Boolean(popup?.open && !popupTarget && !loadingPositions && !registry.loading && !popupBusy && !withdrawBusy);
  const popupOpen = Boolean(popupIsPanel && popup.open && !popupGone);
  const renderTool = (view: RowTool) => view === "activity" ? <ActivityList positionKey={popup!.key}
      savedSignatures={popupTarget?.source === positionSource.id && compound.positionMint === popupTarget.nativeId ? raydiumSavedSignatures(compound) : []}
      records={popupTarget?.source === positionSource.id ? <RaydiumActivityRecords controller={compound} positionMint={popupTarget.nativeId} tokenLabel={poolLabel} /> : undefined} />
    : unavailableReason ? <UnavailableTool id={`${activeView}-view`} reason={unavailableReason} />
    : otherSelected && otherBinding ? <div id={`${activeView}-view`}>{otherBinding.tool(otherSelected, activeView)}</div>
    : view === "withdraw" ? <RaydiumWithdrawTool target={shownWithdraw} exitEstimate={exitEstimate} label={poolLabel} outputs={capabilities.withdrawOutputs}
      onClose={closePopup} onBusyChange={onWithdrawBusy} onConfirmed={() => { void refreshState(); void refreshDiscovery(); refreshReports(); }} />
    : <RaydiumAddTool controller={controller} addUi={addUi} positionCosigner={addDescriptor?.meta.positionCosigner ?? "nft-mint"}
      assetOptions={assetOptions} unsupportedMints={addUnsupported} selectedAsset={selectedAsset} metadata={metadata} busy={busy} inputLabel={inputLabel}
      actionDisabled={actionDisabled} actionLoading={actionLoading} buttonLabel={buttonLabel} onPrimaryAction={primaryAction}
      addStatus={addStatus} displayError={displayError} totalCostPercent={totalCostPercent} poolLabel={poolLabel}
      visibleAttempt={visibleAttempt} onOpenStatus={() => setStatusDialogOpen(true)} />;
  return <div className="min-h-screen bg-canvas text-cream">
    <div className="relative mx-auto max-w-[1280px] px-3 pb-32 pt-3 max-sm:pb-[max(8rem,calc(var(--tx-notice-bottom-offset,0px)+2rem))] sm:px-5 sm:pt-5">
      <SiteHeader wallet={wallet} connected={connected} restoring={restoring} restoreStalled={restoreStalled} onConnect={connect} onDisconnect={disconnect} />

      <main id="main">
      <div className="relative">
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 px-1">
        <h1 className="text-xl font-semibold text-cream sm:text-2xl">Portfolio</h1>
        <div className="flex flex-wrap items-center gap-2">
          <ReclaimRentButton disabled={anyBusy} onReclaimed={refreshAll} />
          <button type="button" disabled={(!wallet && !(external && onRescan)) || anyBusy} onClick={refreshAll}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold text-cream/80 transition-colors hover:border-white/40 disabled:opacity-40">
            <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${loadingDiscovery || compound.loading ? "animate-spin motion-reduce:animate-none" : ""}`} />Refresh
          </button>
        </div>
      </div>

      {allPositions.length > 0 && <PortfolioSummary totals={portfolio} cumulativeFeesUpdating={figureKeys.some((key) => !figures[key]?.historyError && figures[key]?.retained === true)}
        cumulativeFeesUnavailable={figureKeys.some((key) => figures[key]?.historyError && figures[key]?.figures.cumulativeFeesUsd === null)}
        compoundAll={{ count: compoundAllInputs.length, busy: !compoundAll.running && popupBusy, onOpen: () => compoundAll.openWith(compoundAllInputs) }} />}
      <CompoundAllDialog open={compoundAll.open} state={compoundAll.state} labelOf={(key) => compoundAllChecklistLabel(key, portfolioRows, allPositions, pairOf)}
        dexName={(dex) => dexDescriptors.descriptorFor(dex)?.displayName ?? dex} actions={compoundAll.actions} onClose={compoundAll.close}
        skipPref={compoundAll.skipPref} onSkipPrefChange={compoundAll.setSkipPref} />
      {allPositions.length > 0 && <PortfolioHistoryStatus rows={figureKeys.flatMap((key) => figures[key] ? [figures[key]!] : [])} />}

      <AllPositionsSection showEmpty={showEmpty} connected={connected} restoring={restoring} onConnect={connect}
        rows={allPositions.length ? <PortfolioPositionList groups={groups} rows={portfolioRows} disabled={popupBusy}
          popup={popup ? { key: popup.key, tool: popup.view, open: popup.open } : null}
          onOpenDetail={openDetail} onAction={openTool} onClosePopup={closePopup} /> : null}
        discoveryFailed={Boolean(discoveryError)} hasLastList={Boolean(discovery)}
        registryLoadingNames={[...registry.loadingNames, ...evmRegistry.loadingNames]} registryErrors={[...registry.errors, ...evmRegistry.errors]} externalStatus={external?.status} />
      </div>
      </main>
      <SiteFooter variant="app" />
    </div>
    {popupIsPanel && <PositionToolDialog view={popup.view} open={popupOpen} onClose={closePopup} title={toolPopupTitle(popup.view, portfolioRows.get(popup.key))}
      selectedKey={selectedKey} targetLabel={selectedItem ? `${pairOf(selectedItem)} · #${short(selectedItem.nativeId)}` : null}
      aligned={popupAligned} renderTool={() => renderTool(popup.view)} />}
    {detail !== null && <PositionDetailDialog onClose={closeDetail} row={detailRow} item={detailItem} noActionReason={detailNoActionReason}
      detailMint={detailMint} foreign={detailForeign} registry={detailRegistry} external={external} initialWallet={initialWallet} previewPoolId={previewPoolId} />}
    <TransactionStatusDialog attempt={visibleAttempt} status={attemptStatus} error={error} open={statusDialogOpen}
      onOpenChange={setStatusDialogOpen}
      onRetry={selectionAligned && !busy && retryAdd ? () => { if (!selectionAligned || busy) return; setStatusDialogOpen(false); retryAdd(); } : undefined} />

  </div>;
}

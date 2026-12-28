"use client";
import "@/lib/engine-host";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatAmount } from "@sofinance/engine/amount";
import { quoteIsFresh } from "@sofinance/engine/quote-math";
import { OPEN_RANGE_UI_PRESETS, type OpenRangePreset } from "@sofinance/engine/open-range-presets";
import { createJupiterRelayStore } from "@/lib/jupiter/browser-relay";
import { useWalletConnection } from "./wallet-connection";
import { useCancelCheckPending } from "@/lib/tx-pipeline";
import { useOpenAttempt } from "./use-open-attempt";

import { useOpenPreview, useOpenPreviewEffect } from "./transactions/open/use-open-preview";
import { useOpenSubmission, useOpenSubmissionCommand } from "./transactions/open/use-open-submission";
import { useSolSwapRecovery } from "./transactions/open/use-sol-swap-recovery";
import { txFlowBusy, txFlowCloseLocked } from "./transactions/tx-flow/tx-flow-stage";
import { listOpenInputAssets } from "./transactions/open/open-input-assets";
import { openActionBlockedReason, openFormError, openSubmitStage, openWalletBlockedReason, parseOpenAmount } from "./transactions/open/open-form-model";
import type { OpenPositionPair } from "./transactions/open/open-position-pair";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { useOpenFormState } from "./transactions/open/use-open-form-state";
import { useOpenOutcomeEvents } from "./transactions/open/use-open-outcome-events";
import { pendingSwapFor, useOpenSwapReceipt } from "./transactions/open/use-open-swap-receipt";
import { useOpenWalletDiscovery } from "./transactions/open/use-open-wallet-discovery";

export type { OpenPositionPair };
export { listOpenInputAssets };
export { QUOTE_ERROR_POLL_PAUSE_MS, RELAY_QUOTE_POLL_MS, OPEN_QUOTE_TIMEOUT_MS } from "./transactions/open/use-open-preview";
export { OPEN_PREPARE_TIMEOUT_MS } from "./transactions/open/use-open-submission";

/**
 * The Raydium open-position modal: pick an input, an amount and a range, quote it, then sign (as one transaction, or as a
 * SOL swap step then the open). Composes the form state, wallet discovery, quote preview, submission command, swap-step
 * receipt and outcome events; the busy and close-lock rules come from the shared transaction-flow stages.
 */
export function useOpenPositionController(pair: OpenPositionPair | null, deepLink: PoolPreviewParams = EMPTY_POOL_PREVIEW) {
  const { address: wallet, connected, connect, signTransaction, signAndSendTransaction } = useWalletConnection();
  const txWallet = useMemo(() => ({ address: wallet ?? "", signTransaction, signAndSendTransaction }),
    [wallet, signTransaction, signAndSendTransaction]);
  const open = useOpenAttempt(wallet);
  useOpenOutcomeEvents(open, pair, wallet);
  const form = useOpenFormState(deepLink);
  const { inputMint, inputKind, amount, rangePreset, centerOnParity, minPrice, maxPrice, tickLower, tickUpper } = form;
  const preview = useOpenPreview();
  const { quote, setQuote, quoteLoading, setQuoteLoading, quoteError, setQuoteError,
    setQuoteRevision, invalidateQuote } = preview;
  const submission = useOpenSubmission();
  const { operationStage, openStep, swapReceipt, setSwapReceipt } = submission;
  // Discovery and submission share this error; form commands clear it synchronously.
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const walletRef = useRef(wallet);
  const jupiterStoreRef = useRef(createJupiterRelayStore());
  const activeRef = useRef(false);
  const lifetimeRef = useRef(0);
  const identityKey = JSON.stringify([wallet, pair?.poolAddress, inputMint, inputKind, amount, rangePreset, centerOnParity, minPrice, maxPrice, tickLower, tickUpper]);
  // Each committed A→B→A has a distinct token; speculative renders never publish it.
  const identity = useMemo(() => ({ key: identityKey, connected }), [identityKey, connected]);
  const identityRef = useRef(identity);
  useLayoutEffect(() => {
    activeRef.current = connected;
    walletRef.current = wallet;
    identityRef.current = identity;
    return () => {
      activeRef.current = false;
      // Cleanup runs for committed identity changes and retained-tree disconnects.
      // Never publish speculative render values into these shared refs.
      lifetimeRef.current += 1;
    };
  }, [connected, wallet, identity]);
  const samePool = open.attempt?.poolId === pair?.poolAddress;
  const submitStage = openSubmitStage({ operationStage, pending: open.pending, loaded: open.loaded, samePool, status: open.status });
  const retryRef = useRef<() => void>(() => {});
  const retryOpen = useCallback(() => retryRef.current(), []);
  const signature = open.status ? open.attempt?.signature ?? "" : "";
  const positionMint = samePool ? open.attempt?.nftMint ?? "" : "";

  const fresh = quote ? quoteIsFresh(quote.expiresAt, now) : false;
  // A transaction (or the swap step) is in flight, or the last open is still pending: nothing may be resent.
  const busy = txFlowBusy(operationStage) || open.pending;
  const swapRecovery = useSolSwapRecovery({ wallet, connected, blocked: busy, onReceipt: (receipt) => {
    if (receipt.wallet === wallet && receipt.poolId === pair?.poolAddress) setSwapReceipt(receipt, { persist: false });
  } });
  const pendingSwap = pendingSwapFor(swapReceipt, wallet, pair?.poolAddress, now);
  useOpenSwapReceipt({ wallet, poolAddress: pair?.poolAddress, swapReceipt, setSwapReceipt, submittingRef: submission.submittingRef,
    openStatus: open.status, openSignature: open.attempt?.signature, now });

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(clock);
  }, []);

  const discovery = useOpenWalletDiscovery({ wallet, pair, walletRef, onPick: form.pickInput, onError: setError });
  const inputAssets = useMemo(() => (discovery && pair ? listOpenInputAssets(discovery.assets, pair) : []), [discovery, pair]);
  const selectedAsset = inputAssets.find((item) => item.mint === inputMint && item.kind === inputKind) ?? null;
  const parsedAmount = parseOpenAmount(amount, selectedAsset);
  const formError = openFormError({ amount, selectedAsset, parsedAmount, rangePreset, minPrice, maxPrice });

  useOpenPreviewEffect({ amount, busy, formError, inputKind, inputMint, maxPrice, minPrice, tickLower, tickUpper,
    pair, parsedAmount, rangePreset, centerOnParity, selectedAsset, submitStage, wallet, walletRef, jupiterStoreRef, setNow }, preview);

  const clearQuote = () => {
    submission.invalidateSubmission();
    invalidateQuote();
    // Same-value commands and batched A→B→A still need a replacement reader.
    setQuoteRevision((revision) => revision + 1);
    setQuote(null);
    setQuoteLoading(false);
    setError("");
    setQuoteError("");
  };

  const changeAmount = (value: string) => {
    clearQuote();
    form.setAmount(value);
  };

  const chooseAsset = (kind: "native" | "token", mint: string) => {
    const asset = inputAssets.find((item) => item.kind === kind && item.mint === mint);
    if (asset && !asset.supported) return;
    clearQuote();
    form.setInputKind(kind);
    form.setInputMint(mint);
  };

  const choosePreset = (preset: OpenRangePreset) => {
    clearQuote();
    form.setRangePreset(preset);
    // Custom prices must not survive a return to a named preset, and ticks must not survive a switch to custom.
    if (preset === "custom") {
      form.setTickLower(null);
      form.setTickUpper(null);
    } else {
      form.setMinPrice("");
      form.setMaxPrice("");
    }
  };

  const changeMinPrice = (value: string) => { clearQuote(); form.setMinPrice(value); };
  const changeCenterOnParity = (value: boolean) => { if (!busy) { clearQuote(); form.setCenterOnParity(value); } };
  const changeMaxPrice = (value: string) => { clearQuote(); form.setMaxPrice(value); };
  const canRefreshQuote = !busy && submitStage !== "confirmed" && Boolean(pair && wallet && inputMint &&
    selectedAsset?.eligible && parsedAmount !== null && !formError);
  const refreshQuote = () => {
    if (!canRefreshQuote || quoteLoading) return;
    clearQuote();
  };

  const fillMax = () => {
    if (!selectedAsset) return;
    changeAmount(formatAmount(selectedAsset.balance, selectedAsset.decimals, selectedAsset.decimals));
  };

  const signAndSend = useOpenSubmissionCommand({ pair, wallet, inputMint, inputKind, amount, rangePreset, centerOnParity,
    minPrice, maxPrice, tickLower, tickUpper, parsedAmount, quote, fresh, busy, identity, open, txWallet, retry: retryOpen,
    activeRef, walletRef, identityRef, lifetimeRef, jupiterStoreRef, setError, setNow, setQuote, setQuoteLoading }, submission);
  useEffect(() => { retryRef.current = () => { void signAndSend(); }; }, [signAndSend]);

  const walletBlockedReason = openWalletBlockedReason({ connected, selectedAsset, inputAssets, pair });

  // A cancelled open (or its SOL swap step) on this pool is still being checked on Solana: no second one yet.
  const cancelPending = useCancelCheckPending("open", pair?.poolAddress);
  const actionBlockedReason = openActionBlockedReason({ swapRecoveryInvalid: swapRecovery.invalid, swapRecoveryError: swapRecovery.error,
    cancelPending, unconfirmedSwap: !!swapRecovery.attempt, openPending: open.pending, pendingSwap: !!pendingSwap, connected, rangePreset,
    minPrice, maxPrice, formError, walletBlockedReason, quoteLoading, hasQuote: !!quote, fresh, quoteError, parsedAmount });
  const actionDisabled = busy || swapRecovery.checking || Boolean(actionBlockedReason);
  // Signing or sending is in progress: closing now would hide the result, so the modal stays open.
  const closeLocked = txFlowCloseLocked(operationStage);
  // Keep retry admission/preparation errors separate from errors awaiting chain verification.
  const retryError = (open.status === "failed" || open.status === "expired") &&
    submission.retryError?.signature === open.attempt?.signature ? submission.retryError?.message : "";

  return {
    wallet, connected, connect, inputAssets, selectedAsset, inputMint, inputKind,
    amount, rangePreset, centerOnParity, changeCenterOnParity, minPrice, maxPrice, tickLower, tickUpper, setBandTicks: form.setBandTicks, quote, quoteLoading, quoteError: formError || quoteError,
    error: swapRecovery.error || retryError || open.error || (open.status === "confirmed" ? "" : error),
    submitStage, signature, positionMint, openStep, pendingSwap,
    unconfirmedSwap: swapRecovery.attempt, checkingSwap: swapRecovery.checking,
    recheckSwap: swapRecovery.recheck,
    solTwoStep: inputKind === "native" || Boolean(pendingSwap),
    presets: OPEN_RANGE_UI_PRESETS, fresh, busy, closeLocked, reprepare: (submission.reprepare || (samePool && (open.status === "expired" || open.status === "failed"))) && !busy,
    actionDisabled, actionBlockedReason, walletBlockedReason, changeAmount, chooseAsset, choosePreset,
    setMinPrice: changeMinPrice, setMaxPrice: changeMaxPrice, fillMax, signAndSend,
    now, refreshQuote, canRefreshQuote, retryConfirmation: open.retry,
    dismissPendingSwap: () => { if (!busy) setSwapReceipt(null); },
    createAnother: () => { if (!busy && open.canSubmit()) { open.dismissTerminal(); clearQuote(); } },
  };
}

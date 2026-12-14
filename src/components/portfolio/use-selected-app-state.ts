/**
 * Effects and small state machines of the Portfolio page (`SelectedApp`), each behind an explicit interface. They hold
 * no copy and render nothing; SelectedApp composes them and passes the results to the view pieces.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { captureGrowthEvent } from "@/lib/analytics/client";
import { GROWTH_EVENTS } from "@/lib/analytics/events";
import { dexDescriptors } from "@/lib/dex/client";
import { recordActivity } from "@/lib/portfolio/session-activity";
import { safeLocalStorage } from "@/lib/safe-storage";
import type { PositionSourceId } from "@/lib/unified-positions/model";
import { cleanupThroughHost, useCompoundAll } from "../compound-all/use-compound-all";
import { createCompoundAllExecutors } from "../transactions/compound-all/compound-all-executors";
import type { CompoundController } from "../use-compound-controller";
import type { useSelectedController } from "../use-selected-controller";
import type { WalletConnection } from "../wallet-connection";
import { addActivity, cleanupActivities } from "./selected-app-model";

type SelectedController = ReturnType<typeof useSelectedController>;

export type WithdrawTarget = { wallet: string; positionMint: string; mintA: string; mintB: string };

/**
 * Which position the Withdraw panel shows. Step 1 of a 100% withdrawal closes the position, and its confirmation's
 * balances refresh then reads no position (`state` becomes null). Unmounting the Withdraw panel then aborted its run
 * before step 2 (convert) was prepared. So while a withdrawal is running or partly done (busy, or a checkpoint/Resume
 * is pending), the panel stays pinned to its position, but only while that position is still the one selected.
 */
export function useWithdrawPin({ selectionAligned, state, wallet, selectedPositionMint }: {
  selectionAligned: boolean;
  state: SelectedController["state"];
  wallet: string | null | undefined;
  selectedPositionMint: string | undefined;
}) {
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const liveWithdraw: WithdrawTarget | null = selectionAligned && state && wallet && state.positionMint === selectedPositionMint
    ? { wallet, positionMint: state.positionMint, mintA: state.mintA, mintB: state.mintB } : null;
  const liveWithdrawRef = useRef(liveWithdraw);
  useLayoutEffect(() => { liveWithdrawRef.current = liveWithdraw; });
  const [withdrawTarget, setWithdrawTarget] = useState<WithdrawTarget | null>(null);
  // Stable: the panel re-reports busy whenever its own state changes; the pin only moves to a live position.
  const onWithdrawBusy = useCallback((next: boolean) => {
    setWithdrawBusy(next);
    if (next && liveWithdrawRef.current) setWithdrawTarget(liveWithdrawRef.current);
  }, []);
  const pinnedWithdraw = withdrawBusy && withdrawTarget && withdrawTarget.wallet === wallet
    && withdrawTarget.positionMint === selectedPositionMint ? withdrawTarget : null;
  const shownWithdraw = selectionAligned ? liveWithdraw ?? pinnedWithdraw : null;
  return { withdrawBusy, onWithdrawBusy, liveWithdraw, shownWithdraw };
}

/**
 * A deep link (?mint=) wins over the wallet's default selection until the user picks a position themselves. It is
 * applied once per wallet (the controller resets the selection whenever the wallet changes).
 */
export function useLinkedInlinePosition({ wallet, initialMint, discovery, selection, choosePosition }: {
  wallet: string | null | undefined;
  initialMint: string;
  discovery: SelectedController["discovery"];
  selection: SelectedController["selection"];
  choosePosition: (positionMint: string) => void;
}) {
  const linkedPositionWallet = useRef("");
  useEffect(() => {
    if (!wallet || linkedPositionWallet.current === wallet || !initialMint || !discovery) return;
    if (discovery.positions.some((position) => position.positionMint === initialMint)) {
      linkedPositionWallet.current = wallet;
      // Already selected (the wallet's default, or a reload of the ?position= a popup wrote): re-choosing would clear
      // the amount and start a second state read.
      if (selection?.positionMint !== initialMint) choosePosition(initialMint);
    }
  }, [initialMint, discovery, wallet, selection, choosePosition]);
}

/** The Add transaction status dialog; a wallet change closes it. */
export function useStatusDialog(wallet: string | null | undefined) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), 0);
    return () => window.clearTimeout(timer);
  }, [wallet]);
  return [open, setOpen] as const;
}

/** Session-only Activity: signed Add results and cleanup transactions (Compound records are also retained by its controller). */
export function useSessionActivityRecords({ source, visibleAttempt, attemptStatus, error, compound }: {
  source: PositionSourceId;
  visibleAttempt: SelectedController["attempt"];
  attemptStatus: SelectedController["attemptStatus"];
  error: SelectedController["error"];
  compound: Pick<CompoundController, "cleanupBatch" | "positionMint">;
}) {
  useEffect(() => {
    if (!visibleAttempt) return;
    recordActivity(addActivity(source, visibleAttempt, attemptStatus, error));
  }, [source, visibleAttempt, attemptStatus, error]);
  const { cleanupBatch, positionMint } = compound;
  useEffect(() => {
    if (!cleanupBatch) return;
    for (const record of cleanupActivities(source, cleanupBatch, positionMint || "")) recordActivity(record);
  }, [source, cleanupBatch, positionMint]);
}

/** Performance has no tab or page of its own, so $pageview cannot see it: counted each time a position's detail opens. */
export function usePerformanceViewEvent(detail: string | null) {
  useEffect(() => {
    if (detail !== null) captureGrowthEvent(GROWTH_EVENTS.performanceView);
  }, [detail]);
}

/**
 * Compound all (SD-20) shares the selected-position controller's cleanup batch and records; read through a ref so a
 * run that started renders ago always talks to the current controller.
 */
export function useSelectedCompoundAll({ wallet, connected, walletConnection, compound, onEnded, evm }: {
  wallet: string | null | undefined;
  connected: boolean;
  walletConnection: Pick<WalletConnection, "address" | "signTransaction" | "signAndSendTransaction">;
  compound: CompoundController;
  onEnded: () => void;
  evm?: { wallet: { provider: import("@/lib/rhc-wallet/eip1193").Eip1193Provider; address: `0x${string}` } | null; switchTo: (chainId: 4663 | 8453) => Promise<void> } | null;
}) {
  const compoundRef = useRef(compound);
  useLayoutEffect(() => { compoundRef.current = compound; });
  return useCompoundAll({ wallet: connected ? wallet || null : null,
    createDeps: () => {
      if (!wallet || !connected || walletConnection.address !== wallet) return null;
      return createCompoundAllExecutors({
        wallet: { address: wallet, signTransaction: walletConnection.signTransaction, signAndSendTransaction: walletConnection.signAndSendTransaction },
        storage: safeLocalStorage(),
        descriptorFor: (dex) => dexDescriptors.descriptorFor(dex),
        cleanupBatch: cleanupThroughHost({
          reloadSaved: () => compoundRef.current.reloadSaved(),
          cleanupAdmission: () => compoundRef.current.cleanupAdmission(),
          startCleanupBatch: (receipts, onStage) => compoundRef.current.startCleanupBatch(receipts, onStage),
        }),
        // The selected position's Compound screen shows this run's attempt and harvest receipts without a reload.
        onRaydiumSettled: () => compoundRef.current.reloadSaved(),
        evm: evm?.wallet ? { provider: evm.wallet.provider, from: evm.wallet.address, switchTo: evm.switchTo } : null,
      });
    },
    onEnded: () => { onEnded(); void compoundRef.current.refreshState(); },
  });
}

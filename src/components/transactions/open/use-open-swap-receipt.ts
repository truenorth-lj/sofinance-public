"use client";
import { useEffect, useRef, type RefObject } from "react";
import { clearWalletSolSwapReceipts, isSolSwapReceiptExpired, loadSolSwapReceipt, receiptStorage,
  type PendingSolSwapReceipt } from "./sol-swap-receipt-store";

type SetSwapReceipt = (receipt: PendingSolSwapReceipt | null, options?: { persist?: boolean }) => void;

/** Step 1/2 landed for this wallet + pool and has not expired: the form offers "Continue open (2/2)". */
export function pendingSwapFor(receipt: PendingSolSwapReceipt | null, wallet: string | undefined, poolAddress: string | undefined,
  now: number): PendingSolSwapReceipt | null {
  return receipt && receipt.wallet === wallet && receipt.poolId === poolAddress &&
    !(now > 0 && isSolSwapReceiptExpired(receipt, now)) ? receipt : null;
}

/**
 * Keeps the persisted step 1/2 receipt of a two-step SOL open in step with the wallet and pool: hydrates it (it survives
 * input edits, closing the modal and a reload), drops a previous wallet's receipts on a wallet switch (not on a transient
 * disconnect), and clears it once its own step 2/2 confirms or it expires.
 */
export function useOpenSwapReceipt({ wallet, poolAddress, swapReceipt, setSwapReceipt, submittingRef, openStatus, openSignature, now }: {
  wallet: string | undefined;
  poolAddress: string | undefined;
  swapReceipt: PendingSolSwapReceipt | null;
  setSwapReceipt: SetSwapReceipt;
  submittingRef: RefObject<object | null>;
  openStatus: string | null;
  openSignature: string | undefined;
  now: number;
}) {
  const lastWalletRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const previous = lastWalletRef.current;
    if (wallet) lastWalletRef.current = wallet;
    const timer = window.setTimeout(() => {
      const storage = receiptStorage();
      if (storage && wallet && previous && previous !== wallet) clearWalletSolSwapReceipts(storage, previous);
      if (submittingRef.current) return;
      const loaded = storage && wallet && poolAddress ? loadSolSwapReceipt(storage, wallet, poolAddress, Date.now()) : null;
      setSwapReceipt(loaded, { persist: false });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [wallet, poolAddress, setSwapReceipt, submittingRef]);
  useEffect(() => {
    if (!swapReceipt) return;
    // The two-step deposit is complete once ITS step-2 open confirms; the receipt also lapses when it expires.
    const consumed = openStatus === "confirmed" && Boolean(swapReceipt.openSignature) &&
      openSignature === swapReceipt.openSignature;
    if (consumed || (now > 0 && isSolSwapReceiptExpired(swapReceipt, now))) setSwapReceipt(null);
  }, [openStatus, openSignature, swapReceipt, setSwapReceipt, now]);
}

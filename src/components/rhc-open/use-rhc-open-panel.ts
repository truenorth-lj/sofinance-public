import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { OpenFlowResult, OpenStepId, RhcPoolView, WalletBalances } from "@/lib/dex/evm-client";
import { createRhcOpenActions } from "./rhc-open-actions";
import { rhcOpenClient } from "./rhc-open-client";
import {
  RHC_DEFAULT_HALF_WIDTH, rhcOpenHistory, type RhcExecResult, type RhcPrepareRequest, type RhcRangeChange, type RhcReceiptPoll,
  type RhcSent, type RhcSigned, type RhcWallet,
} from "./rhc-open-model";
import type { RhcOpenContext } from "./rhc-open-tx";
import { useRhcOpenWalletEffects } from "./use-rhc-open-wallet-effects";

const { rhcOpenAttemptKey, rhcOpenStorage, subscribeRhcOpenAttempt } = rhcOpenClient.attempt;

export type RhcOpenPanelOptions = {
  pool: RhcPoolView | null; signingEnabled: boolean; receiptPoll?: RhcReceiptPoll;
  /** A wallet already connected elsewhere on the page (`/app` My positions). */
  initialWallet?: RhcWallet | null;
  /**
   * The app-wide EVM session's `connect` (nav "EVM wallet"). When given, the panel follows `initialWallet` exactly
   * (a nav disconnect clears it here too) and its own Connect button connects that same session.
   */
  connectWallet?: () => Promise<RhcWallet>;
  /** Ask the wallet to connect as soon as the panel opens (the user just chose this Robinhood Chain pool). */
  autoConnect?: boolean;
  onWalletChange?: (wallet: RhcWallet) => void;
  /** Called after an open transaction confirms and its position NFT is tracked. */
  onOpened?: (positionId: string) => void;
};

/** This wallet's stored open attempt, read from localStorage and kept in sync across tabs. */
function useRhcOpenHistory(wallet: RhcWallet | null) {
  const getSnapshot = useCallback(() => {
    if (!wallet) return null;
    try { return rhcOpenStorage().getItem(rhcOpenAttemptKey(wallet.address)); } catch { return "unreadable"; }
  }, [wallet]);
  const rawAttempt = useSyncExternalStore(subscribeRhcOpenAttempt, getSnapshot, () => null);
  return useMemo(() => rhcOpenHistory(rawAttempt, wallet), [rawAttempt, wallet]);
}

/**
 * State and effects of the Robinhood Chain Uniswap v4 open panel. Commands only run when published by the current
 * committed render, and a wallet/pool identity change revokes the preview and any in-flight command.
 * Returns null when pool data is unavailable.
 */
export function useRhcOpenPanel({ pool, signingEnabled, receiptPoll, initialWallet = null, connectWallet, autoConnect = false, onWalletChange, onOpened }: RhcOpenPanelOptions) {
  const [wallet, setWallet] = useState<RhcWallet | null>(initialWallet);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState<0 | 1>(0);
  const [amount, setAmount] = useState("1");
  const [halfWidth, setHalfWidth] = useState<number>(RHC_DEFAULT_HALF_WIDTH);
  const [tickOverride, setTickOverride] = useState<number | null>(null);
  const [rangeChanged, setRangeChanged] = useState<RhcRangeChange | null>(null);
  const [result, setResult] = useState<OpenFlowResult | null>(null);
  const [prepared, setPrepared] = useState<{ request: RhcPrepareRequest } | null>(null);
  const [step, setStep] = useState<OpenStepId | null>(null);
  const [signed, setSigned] = useState<RhcSigned | null>(null);
  const [exec, setExec] = useState<RhcExecResult | null>(null);
  const [sent, setSent] = useState<RhcSent | null>(null);
  const [balances, setBalances] = useState<WalletBalances | null>(null);
  const [positionsKey, setPositionsKey] = useState(0);

  const mounted = useRef(false), revision = useRef(0), running = useRef<object | null>(null);
  const [walletChanged, setWalletChanged] = useState(false);
  // Only a command published by the current committed render may start work.
  const command = useMemo(() => ({ wallet, pool, signingEnabled, busy, walletChanged,
    side, amount, halfWidth, result, prepared, step, signed, exec }), [wallet, pool, signingEnabled, busy, walletChanged,
    side, amount, halfWidth, result, prepared, step, signed, exec]);
  const committedCommand = useRef<object | null>(null);
  useLayoutEffect(() => {
    committedCommand.current = command;
    return () => { committedCommand.current = null; };
  }, [command]);
  useLayoutEffect(() => {
    mounted.current = true;
    revision.current += 1;
    return () => { mounted.current = false; revision.current += 1; };
  }, [wallet, pool?.poolId, pool?.status, signingEnabled, initialWallet]);
  useLayoutEffect(() => {
    if (!wallet) return;
    const invalidate = () => { committedCommand.current = null; revision.current += 1; setWalletChanged(true); };
    for (const event of ["accountsChanged", "chainChanged", "disconnect"]) wallet.provider.on?.(event, invalidate);
    return () => { for (const event of ["accountsChanged", "chainChanged", "disconnect"]) wallet.provider.removeListener?.(event, invalidate); };
  }, [wallet]);
  const history = useRhcOpenHistory(wallet);
  const hasPending = history.invalid || Boolean(history.attempt);
  useLayoutEffect(() => {
    // A committed external wallet/pool change revokes the old preview as well as in-flight commands.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset form-owned transaction state at this identity boundary.
    setResult(null); setPrepared(null); setStep(null); setSigned(null); setExec(null); setSent(null);
    setTickOverride(null); setRangeChanged(null);
    if (initialWallet || connectWallet) { setWallet(initialWallet); setWalletChanged(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `connectWallet` only marks the panel as following the shared session.
  }, [initialWallet, pool?.poolId]);
  useRhcOpenWalletEffects({ pool, wallet, initialWallet, connectWallet, autoConnect, onWalletChange, setWallet, setError, setBusy, setBalances });

  if (!pool) return null;
  // Built when a command runs (never during render), from this render's snapshot.
  const context = (): RhcOpenContext => ({
    pool, wallet, signingEnabled, receiptPoll, connectWallet, onWalletChange, onOpened, command,
    state: { busy, walletChanged, side, amount, halfWidth, tickOverride, result, prepared, step, signed, exec, balances, history },
    refs: { mounted, revision, running, committedCommand },
    set: {
      wallet: setWallet, error: setError, busy: setBusy, walletChanged: setWalletChanged, side: setSide, amount: setAmount,
      halfWidth: setHalfWidth, tickOverride: setTickOverride, rangeChanged: setRangeChanged, result: setResult, prepared: setPrepared,
      step: setStep, signed: setSigned, exec: setExec, sent: setSent, balances: setBalances, positionsKey: setPositionsKey,
    },
  });
  return {
    pool, wallet, error, busy, walletChanged, side, halfWidth, amount, tickOverride, rangeChanged, result, step, exec, sent, balances,
    positionsKey, history, hasPending, actions: createRhcOpenActions(context),
  };
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import type { ReclaimItem, ReclaimScan } from "@/lib/reclaim-rent/model";
import { broadcastReclaim, confirmReclaim, prepareReclaim, scanReclaim } from "@/lib/reclaim-rent/client";
import { runReclaim, type ReclaimProgress, type ReclaimRunDeps, type ReclaimRunResult } from "@/lib/reclaim-rent/run-client";
import { defaultSelection, reconcileSelection, toggleSelection } from "@/lib/reclaim-rent/selection";

const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); };

type Loaded = { request: number; scan: ReclaimScan | null; failed: boolean };

/**
 * The Reclaim rent dialog's state (a fresh instance per opening, see the button's key): one scan when it opens and one more
 * per "Scan again" or finished run, the user's ticks, and one run at a time. Nothing is signed until Reclaim is pressed,
 * and the wallet approves every transaction itself.
 */
export function useReclaimRent({ wallet, signTransaction, open, onReclaimed }: {
  wallet: string | null; signTransaction: (transaction: VersionedTransaction) => Promise<VersionedTransaction>; open: boolean; onReclaimed: () => void;
}) {
  // A scan is "in flight" while the newest request has no answer yet; state is only set from the request's own callbacks.
  const [request, setRequest] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ request: -1, scan: null, failed: false });
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<ReclaimProgress | null>(null);
  const [result, setResult] = useState<ReclaimRunResult | null>(null);
  const [runError, setRunError] = useState(false);
  const previous = useRef<ReclaimScan | null>(null);
  const running = progress !== null;

  useEffect(() => {
    if (!open || !wallet) return;
    const controller = new AbortController();
    scanReclaim(wallet, controller.signal).then((scan) => {
      if (controller.signal.aborted) return;
      const before = previous.current;
      previous.current = scan;
      setSelected((current) => before ? reconcileSelection(current, new Set(before.items.map((item) => item.id)), scan.items) : defaultSelection(scan.items));
      setLoaded((last) => last.request > request ? last : { request, scan, failed: false });
    }, () => { if (!controller.signal.aborted) setLoaded((last) => last.request > request ? last : { request, scan: last.scan, failed: true }); });
    return () => controller.abort();
  }, [open, wallet, request]);

  const rescan = useCallback(() => setRequest((value) => value + 1), []);
  const scanning = Boolean(open && wallet) && loaded.request !== request;

  const start = useCallback(async (items: readonly ReclaimItem[]) => {
    if (!wallet || running || !items.length) return;
    setResult(null); setRunError(false);
    const deps: ReclaimRunDeps = { prepare: prepareReclaim, decode: (value) => VersionedTransaction.deserialize(fromBase64(value)), sign: signTransaction,
      encode: (transaction) => toBase64(transaction.serialize()), broadcast: broadcastReclaim, signatureOf: (transaction) => bs58.encode(transaction.signatures[0]!),
      confirm: confirmReclaim, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
    try {
      const outcome = await runReclaim(deps, wallet, items.map((item) => item.id), setProgress);
      setResult(outcome);
      if (outcome.closedIds.length) onReclaimed();
    } catch { setRunError(true); }
    finally { setProgress(null); }
    rescan();
  }, [wallet, running, signTransaction, onReclaimed, rescan]);

  return { scan: loaded.scan, scanning, scanFailed: loaded.failed, selected, progress, result, runError, running, rescan, start,
    toggle: (id: string) => setSelected((current) => toggleSelection(current, id)),
    setAll: (ids: string[]) => setSelected(new Set(ids)) };
}

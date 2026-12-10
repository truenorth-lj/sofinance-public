import { cleanupBatchKey, type CleanupBatchAttempt, type CleanupBatchTransaction } from "@/lib/compound-cleanup-batch-attempt";
import { cleanupBatchSettlement } from "@/lib/compound-cleanup-settlement";
import type { CleanupRebroadcaster } from "@/lib/cleanup-rebroadcast";
import { safeLocalStorage } from "@/lib/safe-storage";
import { confirmCleanupTransaction } from "./cleanup-batch-client";
import { confirmableTransactions, withConfirmations } from "./cleanup-batch-model";
import { commitConfirmations, flagTabChanged, type CleanupBatchSession } from "./cleanup-batch-session";

export type CleanupConfirmTiming = { intervalMs?: number; maxWaitMs?: number; sleep?: (ms: number) => Promise<void> };
type CleanupResend = { rebroadcaster: CleanupRebroadcaster; send: (signature: string) => Promise<unknown> };

/** Confirm every sent transaction until the batch settles or the wait expires. Does not sign again. */
export async function settleSignedBatch(session: CleanupBatchSession, wallet: string, initial: CleanupBatchAttempt, timing: CleanupConfirmTiming = {},
  resend?: CleanupResend): Promise<CleanupBatchAttempt> {
  const sleep = timing.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.now() + (timing.maxWaitMs ?? 180_000);
  let current = initial;
  for (;;) {
    if (!session.alive.current || session.latest.current.wallet !== wallet) return current;
    const snapshot = safeLocalStorage().getItem(cleanupBatchKey(wallet));
    if (snapshot !== session.record.current) { flagTabChanged(session); return current; }
    const pending = confirmableTransactions(current, true);
    if (!pending.length) return current;
    const onChain = new Map<string, boolean>();
    const results = await Promise.all(pending.map(async (tx) => {
      try {
        const result = await confirmCleanupTransaction(wallet, tx);
        if (typeof result.onChain === "boolean") onChain.set(tx.signature, result.onChain);
        return { ...tx, status: result.status, chainStatus: result.chainStatus } as CleanupBatchTransaction;
      } catch { return tx; }
    }));
    if (!session.alive.current || session.latest.current.wallet !== wallet) return current;
    if (safeLocalStorage().getItem(cleanupBatchKey(wallet)) !== snapshot) { flagTabChanged(session); return current; }
    const next = withConfirmations(current, results);
    if (JSON.stringify(next) !== snapshot) commitConfirmations(session, current, next);
    current = next;
    if (cleanupBatchSettlement(current) !== "pending") return current;
    // Not on Solana yet and still inside its window: send the same signed bytes again. No new approval, same signature.
    if (resend) for (const tx of current.transactions) {
      if (tx.unsent || tx.status !== "pending") continue;
      void resend.rebroadcaster.tick({ signature: tx.signature, onChain: onChain.get(tx.signature), expiresAt: tx.summary.expiresAt,
        send: () => resend.send(tx.signature) });
    }
    if (Date.now() >= deadline) return current;
    await sleep(timing.intervalMs ?? 4_000);
  }
}

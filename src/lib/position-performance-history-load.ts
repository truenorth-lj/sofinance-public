import type { Connection } from "@solana/web3.js";
import type { PositionEventContext } from "./position-performance-events";
import { parsePositionCashflowEvents } from "./position-performance-events";
import { fetchPositionHistoryTransactions, toChronological, type FetchPositionHistoryOptions,
  type HistoryConnection } from "./position-performance-history";
import { PositionHistoryStoreError, type PositionHistoryProgramId, type PositionHistoryStore } from "./position-history-store-types";
import { syncPositionHistory, type ParsePositionHistoryReceipt, type SyncPositionHistoryOptions, type SyncedPositionHistory } from "./position-history-sync";
import { cachedSyncPositionHistory } from "./position-history-cache";
import { classifyObservedError } from "./observed-error";

const STORE_FALLBACK_CODES = new Set(["POSITION_STORE_UNAVAILABLE", "CONTEXT_MISMATCH"]);
const STORE_FALLBACK_PG = new Set(["23514", "42703", "42P01"]);

function isAbort(error: unknown) {
  return Boolean(error && typeof error === "object" && "name" in error
    && ((error as { name: string }).name === "AbortError" || (error as { name: string }).name === "TimeoutError"));
}

/** Durable history can fail closed during a rolling deploy or a store outage. */
export function isPositionHistoryStoreFallback(error: unknown): boolean {
  if (isAbort(error)) return false;
  if (error instanceof PositionHistoryStoreError && STORE_FALLBACK_CODES.has(error.code)) return true;
  const { pgCode, storeCode } = classifyObservedError(error);
  if (pgCode && STORE_FALLBACK_PG.has(pgCode)) return true;
  if (storeCode && STORE_FALLBACK_CODES.has(storeCode)) return true;
  return error instanceof PositionHistoryStoreError;
}

/** Durable and legacy readers produce the same event ledger for valuation. */
export async function loadPerformanceHistory(options: FetchPositionHistoryOptions & {
  context: PositionEventContext; store?: PositionHistoryStore | null; signal?: AbortSignal;
  maxDetailRequests?: number;
  bypassCache?: boolean; stateFingerprint?: string; afterSignatures?: string[];
  connectionsForSignal?: (signal: AbortSignal) => Pick<SyncPositionHistoryOptions,
    "connection" | "fallbackConnection" | "receiptProvider" | "rpcMetrics">;
  programId?: PositionHistoryProgramId;
  parseReceipt?: ParsePositionHistoryReceipt;
  parseFailure?: "pending" | "throw";
  /** When true, a store outage or unmigrated program_id falls back to the RPC reader. */
  fallbackOnStoreError?: boolean;
}) {
  const checkRefresh = async (result: SyncedPositionHistory, historyConnection: HistoryConnection) => {
    if (options.afterSignatures?.length) {
      const included = new Set(result.history.map(row => row.signature));
      const missing = options.afterSignatures.filter(signature => !included.has(signature));
      let resolved = missing.length === 0;
      const connection = historyConnection as HistoryConnection & { getSignatureStatuses?: Connection["getSignatureStatuses"] };
      if (missing.length && connection.getSignatureStatuses) {
        const observed = await connection.getSignatureStatuses(missing, { searchTransactionHistory: true });
        resolved = missing.every((_, index) => observed.value[index]?.confirmationStatus === "finalized" && Boolean(observed.value[index]?.err));
      }
      result.metric.refreshSignaturesResolved = resolved;
      if (!resolved) {
        result.truncated = true;
        result.metric.historyComplete = false;
        result.metric.canContinue = false;
      }
    }
    return result;
  };
  const loadLegacy = async () => {
    const fetched = await fetchPositionHistoryTransactions(options);
    const history = toChronological(fetched.items).flatMap((info) => {
      if (info.err) return [];
      const events = options.parseReceipt && info.parsedTransaction
        ? options.parseReceipt(info.parsedTransaction, options.context)
        : parsePositionCashflowEvents(info.logMessages, info.parsedTransaction, options.context)
          .filter((event) => event.kind === "open" ? event.poolState === options.context.poolId
            : event.positionNftMint === options.context.positionMint);
      return events.length ? [{ signature: info.signature, blockTime: info.blockTime, slot: info.slot, events }] : [];
    });
    return checkRefresh({ history, signatureCount: fetched.signatureCount, truncated: fetched.truncated, metric: fetched.metric }, options.connection);
  };
  if (options.store) {
    try {
      return await cachedSyncPositionHistory({
        context: options.context, store: options.store, connection: options.connection,
        fallbackConnection: options.fallbackConnection, provider: options.provider,
        maxSignatures: options.maxSignatures, signal: options.signal,
        maxDetailRequests: options.maxDetailRequests,
        bypassCache: options.bypassCache || Boolean(options.afterSignatures?.length), stateFingerprint: options.stateFingerprint,
        programId: options.programId, parseReceipt: options.parseReceipt, parseFailure: options.parseFailure,
      }, async (syncOptions) => {
        // Shared history work must not inherit the first viewer's cancellation.
        const connections = options.connectionsForSignal?.(syncOptions.signal!) ?? {
          connection: syncOptions.connection, fallbackConnection: syncOptions.fallbackConnection };
        const result = await checkRefresh(await syncPositionHistory({ ...syncOptions, ...connections,
          programId: options.programId, parseReceipt: options.parseReceipt, parseFailure: options.parseFailure }), connections.connection);
        // A transaction refresh can issue a final status read after synchronization.
        // Snapshot after that check so physical-attempt totals include it as well.
        if (connections.rpcMetrics) result.metric.rpc = connections.rpcMetrics();
        return result;
      });
    } catch (error) {
      if (!options.fallbackOnStoreError || !isPositionHistoryStoreFallback(error)) throw error;
    }
  }
  return loadLegacy();
}

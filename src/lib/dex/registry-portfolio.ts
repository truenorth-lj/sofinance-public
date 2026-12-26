import type { Connection } from "@solana/web3.js";
import type { PortfolioInput, PortfolioReader } from "@/lib/portfolio/model";
import { positionFigures } from "@/lib/portfolio/figures";
import { logSafeWarn } from "@/lib/safe-error-log";
import { portfolioAbortable, PORTFOLIO_HISTORY_DEADLINE_MS, PORTFOLIO_POSITION_DEADLINE_MS } from "./portfolio-workers";
import type { PositionKey } from "@/lib/unified-positions/model";
import type { DexRegistry } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";
import type { PerformanceReadOptions, PositionPerformance } from "./adapter";

function liveFigures(result: PositionPerformance) {
  const figures = positionFigures(result.report);
  figures.cumulativeFeesUsd = null;
  return figures;
}

function historyFigures(result: PositionPerformance) {
  const figures = positionFigures(result.report);
  if (result.partial) figures.cumulativeFeesUsd = null;
  return figures;
}

/** The Portfolio's per-DEX reader and its shared first-round account keys. */
export function buildPortfolioRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "portfolioAccountKeys" | "preparePortfolio"> {
  return {
    async portfolioAccountKeys(id: string, nativeIds: readonly string[]) {
      const entry = lookup.module(id);
      return entry?.portfolioAccountKeys ? entry.portfolioAccountKeys(nativeIds) : [];
    },
    async preparePortfolio(id: string, input: PortfolioInput, signal: AbortSignal, accounts?: Connection): Promise<PortfolioReader | null> {
      const entry = lookup.module(id);
      if (!entry) return null;
      if (entry.preparePortfolio) return entry.preparePortfolio(input, signal, accounts);
      const { capabilities, ui } = entry.descriptor;
      if (capabilities.signer !== "solana-wallet" || ui?.listPositions === false || !capabilities.performance.supported
        || (entry.enabled && !entry.enabled("performance"))) return null;
      const adapter = await entry.adapter?.();
      if (!adapter) return null;
      if (accounts && entry.prefetchPortfolioAccounts) {
        // Best effort: a failed or slow warm-up leaves each row to read (and retry) its own accounts.
        const ids = input.positions.map((position) => position.key.slice(position.key.indexOf(":") + 1));
        await portfolioAbortable(entry.prefetchPortfolioAccounts(ids, accounts),
          AbortSignal.any([signal, AbortSignal.timeout(PORTFOLIO_POSITION_DEADLINE_MS)])).catch(() => {});
      }
      return async (position, readSignal) => {
        const key = position.key as PositionKey;
        // Start the history clock with the row so a slow live read cannot push history past the 12s outer deadline.
        const historySignal = AbortSignal.any([readSignal, AbortSignal.timeout(PORTFOLIO_HISTORY_DEADLINE_MS)]);
        const readOptions = (skipHistory: boolean): PerformanceReadOptions => ({
          signal: readSignal, ...(accounts ? { accountReads: accounts } : {}), ...(skipHistory ? { skipHistory: true } : {}),
        });
        // Live holdings first: a later history timeout must not blank Shares, Value, or Unclaimed fees.
        let live: PositionPerformance | null = null;
        try {
          live = await portfolioAbortable(adapter.performance(key, readOptions(true)), readSignal);
        } catch (error) {
          logSafeWarn("Portfolio live holdings read failed", { key: position.key, source: id, reason: error });
        }
        try {
          readSignal.throwIfAborted();
          const result = await portfolioAbortable(adapter.performance(key, readOptions(false)), historySignal);
          return { figures: historyFigures(result), evaluatedAt: result.report?.evaluatedAtIso ?? null, historyComplete: !result.partial,
            historyRefreshResolved: false };
        } catch (error) {
          if (!live) throw error;
          logSafeWarn("Portfolio fee history read failed; keeping live holdings", { key: position.key, source: id, reason: error });
          return { figures: liveFigures(live), evaluatedAt: live.report?.evaluatedAtIso ?? null, historyComplete: false,
            historyRefreshResolved: false, historyStatus: "updating" };
        }
      };
    },
  };
}

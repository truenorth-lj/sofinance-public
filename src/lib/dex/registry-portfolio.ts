import type { Connection } from "@solana/web3.js";
import type { PortfolioInput, PortfolioReader } from "@/lib/portfolio/model";
import { positionFigures } from "@/lib/portfolio/figures";
import { portfolioAbortable, PORTFOLIO_POSITION_DEADLINE_MS } from "./portfolio-workers";
import type { PositionKey } from "@/lib/unified-positions/model";
import type { DexRegistry } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";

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
        const result = await adapter.performance(position.key as PositionKey, { signal: readSignal, ...(accounts ? { accountReads: accounts } : {}) });
        const figures = positionFigures(result.report);
        if (result.partial) figures.cumulativeFeesUsd = null;
        return { figures, evaluatedAt: result.report?.evaluatedAtIso ?? null, historyComplete: !result.partial,
          historyRefreshResolved: false };
      };
    },
  };
}

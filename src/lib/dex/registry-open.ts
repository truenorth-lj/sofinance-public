import type { BuildOpen, QuoteOpen } from "./open-prepare";
import type { BuildSolSwapStep, ReadSolSwapDelivery } from "./sol-swap-step";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry, DexModule } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";

/** Resolve from the generic descriptor when no separate native open contract is declared. */
function nativeOpenCapability(entry: DexModule) {
  return entry.descriptor.nativeCapabilities?.open ?? entry.descriptor.capabilities.open;
}

/** Opening a position: build and quote, plus the SOL swap step and its delivery readback. */
export function buildOpenRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "buildOpen" | "quoteOpen" | "buildSolSwapStep" | "readSolSwapDelivery"> {
  return {
    async buildOpen(id: string, command: Parameters<BuildOpen>[0], options?: Parameters<BuildOpen>[1]) {
      const entry = lookup.module(id);
      if (!entry || !nativeOpenCapability(entry).supported || !entry.buildOpen) throw new DexUnsupportedError();
      return entry.buildOpen(structuredClone(command), options ? { ...options } : undefined);
    },
    async quoteOpen(id: string, command: Parameters<QuoteOpen>[0], profile: Parameters<QuoteOpen>[1]) {
      const entry = lookup.module(id);
      if (!entry || !nativeOpenCapability(entry).supported || !entry.quoteOpen) throw new DexUnsupportedError();
      return entry.quoteOpen(structuredClone(command), profile);
    },
    async buildSolSwapStep(id: string, command: Parameters<BuildSolSwapStep>[0]) {
      const entry = lookup.module(id);
      if (!entry || !nativeOpenCapability(entry).supported || !entry.buildSolSwapStep) throw new DexUnsupportedError();
      return entry.buildSolSwapStep({ ...command });
    },
    async readSolSwapDelivery(id: string, command: Parameters<ReadSolSwapDelivery>[0]) {
      const entry = lookup.module(id);
      // Receipt reconciliation is readback, independent of whether new opens are available.
      if (!entry?.readSolSwapDelivery) throw new DexUnsupportedError();
      return entry.readSolSwapDelivery({ ...command });
    },
  };
}

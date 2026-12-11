import type { NativePositionReader } from "./position-read";
import type { DiscoverNativeWallet } from "./wallet-read";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";

/** Native position reads: the registered readers, wallet discovery and listing, performance and range. */
export function buildPositionReadRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "nativePositionReaders" | "discoverNativeWallet" | "listNativePositionRows" | "readPositionPerformance" | "readPositionRange"> {
  const { modules } = lookup;
  const positionReaders = Object.freeze(modules.flatMap(entry => entry.positionReads
    ? [Object.freeze({ ...entry.positionReads, id: entry.descriptor.id })] : []).sort((a, b) => a.order - b.order));
  return {
    nativePositionReaders: () => positionReaders,
    async discoverNativeWallet(id: string, ...args: Parameters<DiscoverNativeWallet>) {
      const entry = lookup.module(id);
      // Account discovery remains available independently of new-operation rollout.
      if (!entry?.discoverWallet) throw new DexUnsupportedError();
      return entry.discoverWallet(...args);
    },
    async listNativePositionRows(id: string, wallet: string) {
      const reader = lookup.module(id)?.positionReads;
      if (!reader?.enabled() || !reader.listing) throw new DexUnsupportedError();
      return reader.listing.read(wallet);
    },
    async readPositionPerformance(id: string, positionMint: string, options: Parameters<NativePositionReader["performance"]>[1]) {
      const reader = lookup.module(id)?.positionReads;
      if (!reader?.enabled()) throw new DexUnsupportedError();
      // Snapshot terms without cloning live cancellation, connection or provider objects.
      const input = { ...options, ...(options.historyAfterSignatures ? { historyAfterSignatures: [...options.historyAfterSignatures] } : {}) };
      return reader.performance(positionMint, input);
    },
    async readPositionRange(id: string, positionMint: string) {
      const reader = lookup.module(id)?.positionReads;
      if (!reader?.enabled()) throw new DexUnsupportedError();
      return reader.range(positionMint);
    },
  };
}

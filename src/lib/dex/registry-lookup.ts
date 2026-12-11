import type { DexModule } from "./registry";
import { normalizeDexId, type DexId } from "./types";

/** The registered modules, in registry order, and the module for an id; what every capability builder reads. */
export type DexModuleLookup = {
  readonly modules: readonly DexModule[];
  /** The module registered under this id (canonical id or one-release legacy alias), or undefined. */
  module(id: string): DexModule | undefined;
};

export function createDexModuleLookup(modules: readonly DexModule[]): DexModuleLookup {
  const byId = new Map<DexId, DexModule>(modules.map((entry) => [entry.descriptor.id, entry]));
  return {
    modules,
    module(id: string) {
      const canonical = normalizeDexId(id);
      return canonical ? byId.get(canonical) : undefined;
    },
  };
}

/** Resolve from the generic descriptor when no separate native contract is declared. */
export function nativePositionCapabilities(entry: DexModule) {
  return entry.descriptor.nativeCapabilities?.positions ?? entry.descriptor.capabilities;
}

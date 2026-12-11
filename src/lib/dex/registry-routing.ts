
import type { DexRegistry } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";

/** Route gates and adapter loading: which pools are listed, which ops a module switches off or rate-limits, and the lazy adapter. */
export function buildRoutingRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "isKnownPool" | "isDisabled" | "isRateLimited" | "adapterFor"> {
  const { modules } = lookup;
  return {
    async isKnownPool(poolId: string) {
      let unavailable = false;
      for (const entry of modules) {
        if (!entry.knownPool) continue;
        try {
          if (await entry.knownPool(poolId)) return true;
        } catch {
          // One venue's list can fail without hiding a pool another venue lists.
          unavailable = true;
        }
      }
      if (unavailable) throw new Error("Pool list is not available right now");
      return false;
    },
    isDisabled(id: string, op: string) {
      const entry = lookup.module(id);
      return Boolean(entry?.enabled && !entry.enabled(op));
    },
    isRateLimited(id: string, op: string, request: Request) {
      const entry = lookup.module(id);
      return Boolean(entry?.rateLimited?.(op, request));
    },
    async adapterFor(id: string) {
      const entry = lookup.module(id);
      return entry?.adapter ? entry.adapter() : null;
    },
  };
}

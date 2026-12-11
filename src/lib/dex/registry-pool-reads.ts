import type { LpPlanReads } from "./lp-plan-read";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";

/** Pool-level reads: LP plan evidence, public protocol pool and range-APR reads, and the daily fee APR series. */
export function buildPoolReadRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "readLpObservations" | "readLpExitPreview" | "protocolPoolReadPolicyFor" | "enabledPublicPoolDiscoveries" | "readProtocolPools" | "readProtocolRangeApr" | "poolDailyApr"> {
  const { modules } = lookup;
  return {
    async readLpObservations(id: string, ...args: Parameters<LpPlanReads["observations"]>) {
      const binding = lookup.module(id)?.lpPlanReads;
      // These are evidence reads, independent of new-operation/generic plan capabilities.
      if (!binding) throw new DexUnsupportedError();
      const [command, ...context] = args;
      return binding.observations(structuredClone(command), ...context);
    },
    async readLpExitPreview(id: string, ...args: Parameters<LpPlanReads["exitPreview"]>) {
      const binding = lookup.module(id)?.lpPlanReads;
      if (!binding) throw new DexUnsupportedError();
      // Primitive terms are captured at entry; live fetch/cancellation objects retain their identity.
      return binding.exitPreview(...args);
    },
    protocolPoolReadPolicyFor(id: string) {
      const binding = lookup.module(id)?.publicPoolReads;
      return binding ? { snapshotBacked: binding.snapshotBacked, rangeAprUnavailableMessage: binding.rangeAprUnavailableMessage } : null;
    },
    enabledPublicPoolDiscoveries() {
      return Object.freeze(modules.flatMap((entry) =>
        entry.publicPoolReads?.discovery.enabled() ? [entry.descriptor.id] : []));
    },
    async readProtocolPools(id: string) {
      const binding = lookup.module(id)?.publicPoolReads;
      if (!binding?.discovery.enabled()) return null;
      return binding.discovery.read();
    },
    async readProtocolRangeApr(id: string, poolId: string) {
      const binding = lookup.module(id)?.publicPoolReads;
      if (!binding?.rangeApr.enabled()) return null;
      return binding.rangeApr.read(poolId);
    },
    async poolDailyApr(poolId: string) {
      // A DEX that cannot tell whether it lists the pool (its pool list is down) throws; the others still get asked,
      // and the first such error is rethrown only when no DEX answered, so the caller never reads it as "unlisted".
      let failure: { error: unknown } | null = null;
      for (const entry of modules) {
        if (!entry.poolDailyApr) continue;
        try {
          const result = await entry.poolDailyApr(poolId);
          if (result) return result;
        } catch (error) {
          failure ??= { error };
        }
      }
      if (failure) throw failure.error;
      return null;
    },
  };
}

import type { InspectCronPools, CronIconInput } from "./cron-discovery";
import type { PoolCronFeed, PoolCronDiscoveryInput, PoolCronLaneInput } from "./pool-cron";
import type { PoolSource } from "@/lib/pool-sources/types";
import type { NativeAprRunInput } from "./apr-refresh";
import { DexUnsupportedError } from "./errors";
import type { DexId } from "./types";
import type { DexRegistry, DexModule, DailyTvlRecordInput, DailyTvlStats } from "./registry";
import type { DexModuleLookup } from "./registry-lookup";

/** What the cron jobs call: token icons, pool inspection, the pool cron feeds and lanes, the native APR run, pool sources and the daily TVL record. */
export function buildCronRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "readCronTokenIcons" | "inspectCronPools" | "poolCronFeeds" | "poolCronPolicyFor" | "publishPoolCron" | "refreshPoolCron" | "prepareNativeAprRun" | "poolSources" | "poolSourceFor" | "recordDailyTvl"> {
  const { modules } = lookup;
  const sources = modules.filter(entry => entry.poolSource).sort((a, b) => a.poolSource!.order - b.poolSource!.order);
  const loadPoolSource = async (entry: DexModule): Promise<PoolSource> => {
    const source = await entry.poolSource!.load();
    if (source.id !== entry.descriptor.id) throw new Error(`${entry.descriptor.id}: pool source "${source.id}" has a different id`);
    return source;
  };
  const poolCronFeeds: readonly PoolCronFeed[] = Object.freeze(modules.flatMap(({ descriptor, poolCron }) => poolCron
    ? [Object.freeze({ id: descriptor.id, displayName: descriptor.displayName, feedKey: poolCron.feedKey, ownLane: Boolean(poolCron.refresh) })] : []));
  return {
    async readCronTokenIcons(id: string, input: CronIconInput) {
      const binding = lookup.module(id)?.readCronTokenIcons;
      if (!binding) throw new DexUnsupportedError();
      return binding({ ...input, mints: [...input.mints] });
    },
    async inspectCronPools(id: string, ...args: Parameters<InspectCronPools>) {
      const binding = lookup.module(id)?.inspectCronPools;
      if (!binding) throw new DexUnsupportedError();
      return binding(...args);
    },
    poolCronFeeds: () => poolCronFeeds,
    poolCronPolicyFor(id: string) {
      const binding = lookup.module(id)?.poolCron;
      if (!binding?.policy) throw new DexUnsupportedError();
      return { ...binding.policy };
    },
    async publishPoolCron(id: string, input: PoolCronDiscoveryInput) {
      const binding = lookup.module(id)?.poolCron;
      if (!binding) throw new DexUnsupportedError();
      // Capture initiating lease authority and seed mints before the module's lazy import.
      return binding.publish({ ...input, lease: { ...input.lease }, seedPairs: input.seedPairs.map(pair => ({ ...pair })) });
    },
    async refreshPoolCron(id: string, input: PoolCronLaneInput) {
      const binding = lookup.module(id)?.poolCron;
      if (!binding?.refresh) throw new DexUnsupportedError();
      return binding.refresh({ ...input, lease: { ...input.lease } });
    },
    async prepareNativeAprRun(id: string, input: NativeAprRunInput) {
      const binding = lookup.module(id)?.nativeAprRefresh;
      if (!binding?.enabled()) return null;
      // Capture lease authority before lazy loading; keep store, client, clock, signal and shared gate live.
      return binding.prepare({ ...input, lease: { ...input.lease } });
    },
    poolSources: async () => Object.freeze(await Promise.all(sources.map(loadPoolSource))),
    poolSourceFor: async id => {
      const entry = lookup.module(id);
      return entry?.poolSource ? loadPoolSource(entry) : null;
    },
    async recordDailyTvl(input: DailyTvlRecordInput) {
      const stats: Partial<Record<DexId, DailyTvlStats>> = {};
      const issues: string[] = [];
      const failures: { dex: DexId; displayName: string; error: unknown }[] = [];
      for (const entry of modules) {
        if (!entry.recordDailyTvl) continue;
        try {
          const result = await entry.recordDailyTvl(input);
          stats[entry.descriptor.id] = result.stats;
          issues.push(...result.issues);
        } catch (error) {
          failures.push({ dex: entry.descriptor.id, displayName: entry.descriptor.displayName, error });
        }
      }
      return { stats, issues, failures };
    },

  };
}

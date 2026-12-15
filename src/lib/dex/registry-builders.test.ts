import { describe, expect, it } from "vitest";
import { createDexDescriptorRegistry, createDexRegistry } from "./registry";
import { createDexModuleLookup } from "./registry-lookup";
import { buildRoutingRegistry } from "./registry-routing";
import { buildCronRegistry } from "./registry-cron";
import { buildPoolReadRegistry } from "./registry-pool-reads";
import { buildPositionReadRegistry } from "./registry-position-reads";
import { buildPortfolioRegistry } from "./registry-portfolio";
import { buildEvmRegistry } from "./registry-evm";
import { buildOpenRegistry } from "./registry-open";
import { buildAddRegistry } from "./registry-add";
import { buildCompoundRegistry } from "./registry-compound";
import { buildWithdrawRegistry } from "./registry-withdraw";
import { buildReclaimRegistry } from "./registry-reclaim";

const BUILDERS = { buildRoutingRegistry, buildCronRegistry, buildPoolReadRegistry, buildPositionReadRegistry, buildPortfolioRegistry, buildEvmRegistry, buildOpenRegistry, buildAddRegistry, buildCompoundRegistry, buildWithdrawRegistry, buildReclaimRegistry };

describe("createDexRegistry capability builders", () => {
  it("gives every registry method exactly one owner, so no builder silently overrides another", () => {
    const lookup = createDexModuleLookup([]);
    const owners = new Map<string, string[]>();
    const add = (owner: string, keys: string[]) => keys.forEach((key) => owners.set(key, [...(owners.get(key) ?? []), owner]));
    add("descriptors", Object.keys(createDexDescriptorRegistry([])));
    for (const [name, build] of Object.entries(BUILDERS)) add(name, Object.keys(build(lookup)));
    expect([...owners].filter(([, by]) => by.length > 1)).toEqual([]);
    expect([...owners.keys()].sort()).toEqual(Object.keys(createDexRegistry([])).sort());
  });
});

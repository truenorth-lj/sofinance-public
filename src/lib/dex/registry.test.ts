import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { fakeEvmDescriptor, fakeEvmModule, fakeSolanaDescriptor, fakeSolanaModule } from "./__contract__/testing/fake-dex";
import { DEX_DESCRIPTORS } from "./descriptors";
import { bpsFeeStrategy, NO_FEE_POLICY } from "./fees";
import { DEX_MODULES } from "./modules";
import { createDexDescriptorRegistry, createDexRegistry } from "./registry";
import { DEX_IDS, normalizeDexId } from "./types";
import type { PoolSource } from "@/lib/pool-sources/types";

describe("DEX ids", () => {
  it("has one canonical spelling for each DEX id and rejects the retired RHC alias", () => {
    expect(DEX_IDS).toEqual(["raydium-clmm", "orca-whirlpool", "meteora-dlmm", "uniswap-v4-rhc", "byreal-clmm", "aerodrome-slipstream", "uniswap-v3-base", "uniswap-v4-base"]);
    expect(normalizeDexId("uniswap-v4-rhc")).toBe("uniswap-v4-rhc");
    expect(normalizeDexId("rhc-uniswap-v4")).toBeNull();
    expect(normalizeDexId("toString")).toBeNull();
    expect(normalizeDexId("")).toBeNull();
  });
});

const DEX_DIR = fileURLToPath(new URL(".", import.meta.url));

/** Every registered DEX must run the shared contract suite from `src/lib/dex/<id>/<id>.contract.test.ts`. */
function missingContractSuites(ids: readonly string[], dir = DEX_DIR): string[] {
  return ids.flatMap((id) => {
    const file = join(dir, id, `${id}.contract.test.ts`);
    if (!existsSync(file)) return [`${id}: missing src/lib/dex/${id}/${id}.contract.test.ts`];
    const source = readFileSync(file, "utf8");
    const imports = /from\s+["'](?:\.\.\/__contract__\/dex-contract|@\/lib\/dex\/__contract__\/dex-contract)["']/.test(source);
    return imports && /\bdescribeDexContract\s*\(/.test(source) ? [] : [`${id}: ${id}.contract.test.ts does not call describeDexContract`];
  });
}

describe("DEX registry", () => {
  it("client descriptors and server modules name the same DEXes", () => {
    expect(DEX_DESCRIPTORS.map((descriptor) => descriptor.id)).toEqual(DEX_MODULES.map((entry) => entry.descriptor.id));
  });

  it("Meteora stays served; Orca serves positions/performance everywhere and its money ops in production (not preview); Uniswap v4 RHC serves only generic positions; Raydium generic ops stay off", () => {
    const meteora = DEX_MODULES.find((entry) => entry.descriptor.id === "meteora-dlmm");
    const orca = DEX_MODULES.find((entry) => entry.descriptor.id === "orca-whirlpool");
    const rhc = DEX_MODULES.find((entry) => entry.descriptor.id === "uniswap-v4-rhc");
    const raydium = DEX_MODULES.find((entry) => entry.descriptor.id === "raydium-clmm");
    expect(meteora?.enabled).toBeUndefined();
    expect(orca?.enabled?.("positions")).toBe(true);
    expect(orca?.enabled?.("performance")).toBe(true);
    const moneyOps = ["quote-open", "open-ranges", "open", "quote-add", "add", "withdraw", "claim", "compound", "recovery"];
    // Production (an unset deploy env): every Orca money op is served; an unknown op never is.
    for (const op of moneyOps) expect(orca?.enabled?.(op), `production ${op}`).toBe(true);
    expect(orca?.enabled?.("__proto__")).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_SOFI_DEPLOY_ENV", "preview");
    try {
      for (const op of [...moneyOps, "__proto__"]) expect(orca?.enabled?.(op), `preview ${op}`).toBe(false);
      expect(orca?.enabled?.("positions")).toBe(true);
    } finally { vi.unstubAllEnvs(); }
    expect(rhc?.enabled?.("open")).toBe(false);
    expect(rhc?.enabled?.("withdraw")).toBe(false);
    expect(rhc?.enabled?.("positions")).toBe(true);
    expect(rhc?.enabled?.("performance")).toBe(false);
    expect(rhc?.enabled?.("quote-open")).toBe(false);
    expect(rhc?.rateLimited).toEqual(expect.any(Function));
    expect(raydium?.enabled?.("positions")).toBe(false);
    expect(raydium?.enabled?.("open")).toBe(false);
    expect(raydium?.enabled?.("withdraw")).toBe(false);
    expect(raydium?.enabled?.("compound")).toBe(false);
    const registry = createDexRegistry(DEX_MODULES);
    expect(registry.isDisabled("meteora-dlmm", "positions")).toBe(false);
    expect(registry.isDisabled("meteora-dlmm", "performance")).toBe(false);
    expect(registry.isDisabled("orca-whirlpool", "positions")).toBe(false);
    expect(registry.isDisabled("orca-whirlpool", "performance")).toBe(false);
    expect(registry.isDisabled("orca-whirlpool", "quote-open")).toBe(false);
    expect(registry.isDisabled("orca-whirlpool", "withdraw")).toBe(false);
    expect(registry.isDisabled("uniswap-v4-rhc", "open")).toBe(true);
    expect(registry.isDisabled("uniswap-v4-rhc", "withdraw")).toBe(true);
    expect(registry.isDisabled("uniswap-v4-rhc", "positions")).toBe(false);
    expect(registry.isDisabled("uniswap-v4-rhc", "performance")).toBe(true);
    expect(registry.isDisabled("uniswap-v4-rhc", "quote-open")).toBe(true);
    expect(registry.isDisabled("raydium-clmm", "positions")).toBe(true);
    expect(registry.isDisabled("raydium-clmm", "open")).toBe(true);
    expect(registry.isDisabled("raydium-clmm", "withdraw")).toBe(true);
    expect(registry.isDisabled("raydium-clmm", "compound")).toBe(true);
  });

  it("runs the shared contract suite for every registered DEX", () => {
    expect(missingContractSuites(DEX_MODULES.map((entry) => entry.descriptor.id))).toEqual([]);
  });

  it("reports a registered DEX without a contract suite", () => {
    expect(missingContractSuites(["not-yet-registered"])).toEqual(["not-yet-registered: missing src/lib/dex/not-yet-registered/not-yet-registered.contract.test.ts"]);
    const dir = mkdtempSync(join(tmpdir(), "dex-contract-"));
    try {
      mkdirSync(join(dir, "meteora-dlmm"));
      writeFileSync(join(dir, "meteora-dlmm", "meteora-dlmm.contract.test.ts"), "import { it } from \"vitest\";\nit.skip(\"later\", () => {});\n");
      expect(missingContractSuites(["meteora-dlmm"], dir)).toEqual(["meteora-dlmm: meteora-dlmm.contract.test.ts does not call describeDexContract"]);
      writeFileSync(join(dir, "meteora-dlmm", "meteora-dlmm.contract.test.ts"), "import { describeDexContract } from \"../__contract__/dex-contract\";\ndescribeDexContract(meteoraModule, fixtures);\n");
      expect(missingContractSuites(["meteora-dlmm"], dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("looks DEXes up by canonical id and merges per-position overrides", async () => {
    const blocked = { supported: false, reason: "Only the owner can close this position" } as const;
    const evm = { ...fakeEvmDescriptor, positionCapabilities: (position: UnifiedPosition) => (position.nativeId === "7" ? { withdraw: blocked } : {}) };
    const registry = createDexRegistry([fakeSolanaModule, { ...fakeEvmModule, descriptor: evm }]);
    expect(registry.descriptorFor("uniswap-v4-rhc")).toBe(evm);
    expect(registry.descriptorFor("rhc-uniswap-v4")).toBeNull();
    expect(registry.descriptorFor("orca-whirlpool")).toBeNull();
    expect(await registry.adapterFor("orca-whirlpool")).toBeNull();
    expect((await registry.adapterFor("meteora-dlmm"))?.descriptor).toBe(fakeSolanaDescriptor);
    const position = { source: "uniswap-v4-rhc", nativeId: "7" } as UnifiedPosition;
    expect(registry.capabilitiesFor(position)?.withdraw).toBe(blocked);
    expect(registry.capabilitiesFor({ ...position, nativeId: "8" })).toBe(evm.capabilities);
    expect(registry.capabilitiesFor({ ...position, source: "orca-whirlpool" })).toBeNull();
    expect(await registry.poolSources()).toEqual([]);
  });

  it("propagates source load failures without falling back to another protocol", async () => {
    const failure = new Error("source load failed");
    const registry = createDexRegistry([{ ...fakeSolanaModule, poolSource: { order: 1, load: async (): Promise<PoolSource> => { throw failure; } } }]);
    await expect(registry.poolSourceFor(fakeSolanaDescriptor.id)).rejects.toBe(failure);
    await expect(registry.poolSources()).rejects.toBe(failure);
  });

  it("runs each DEX's daily TVL record and keeps going past one that throws", async () => {
    const stats = { date: "2026-11-01", pools: 2, alreadySaved: 0, saved: 2, failed: 0 };
    const input = { lease: { job: "rwa-apr-refresh", owner: "o", epoch: 1 } } as never;
    const down = new Error("store down");
    const registry = createDexRegistry([
      { ...fakeEvmModule, recordDailyTvl: async () => { throw down; } },
      { ...fakeSolanaModule, recordDailyTvl: async (arg) => { expect(arg).toBe(input); return { stats, issues: ["1 pool late"] }; } },
    ]);
    expect(await registry.recordDailyTvl(input)).toEqual({
      stats: { "meteora-dlmm": stats }, issues: ["1 pool late"],
      failures: [{ dex: fakeEvmDescriptor.id, displayName: fakeEvmDescriptor.displayName, error: down }],
    });
    expect(await createDexRegistry([fakeSolanaModule]).recordDailyTvl(input)).toEqual({ stats: {}, issues: [], failures: [] });
  });


  it("isDisabled is false by default (Meteora has no enabled hook) and true only when a hook returns false", () => {
    const alwaysOn = createDexRegistry([fakeSolanaModule]);
    expect(alwaysOn.isDisabled("meteora-dlmm", "positions")).toBe(false);
    expect(alwaysOn.isDisabled("meteora-dlmm", "performance")).toBe(false);
    expect(alwaysOn.isDisabled("nope", "positions")).toBe(false);
    const gated = createDexRegistry([{ ...fakeSolanaModule, enabled: () => false }]);
    expect(gated.isDisabled("meteora-dlmm", "positions")).toBe(true);
    expect(gated.isDisabled("meteora-dlmm", "performance")).toBe(true);
    const byOp = createDexRegistry([{ ...fakeSolanaModule, enabled: (op) => op === "positions" }]);
    expect(byOp.isDisabled("meteora-dlmm", "positions")).toBe(false);
    expect(byOp.isDisabled("meteora-dlmm", "performance")).toBe(true);
  });

  it("refuses duplicate ids, invalid fee policies and mismatched pool sources", async () => {
    expect(() => createDexDescriptorRegistry([fakeSolanaDescriptor, fakeSolanaDescriptor])).toThrow(/registered twice/);
    const badFees = { ...fakeEvmDescriptor, meta: { ...fakeEvmDescriptor.meta, feePolicy: { ...NO_FEE_POLICY, open: { kind: "swap-input-bps", bps: 101 } } } } as typeof fakeEvmDescriptor;
    expect(() => createDexDescriptorRegistry([badFees])).toThrow(/101 bps/);
    const poolSource = { order: 0, load: async () => ({ id: "raydium-clmm" } as never) };
    const registry = createDexRegistry([{ ...fakeSolanaModule, poolSource }]);
    await expect(registry.poolSources()).rejects.toThrow(/different id/);
    await expect(registry.poolSourceFor(fakeSolanaDescriptor.id)).rejects.toThrow(/different id/);
    expect(() => createDexRegistry([{ ...fakeSolanaModule, poolSource: { ...poolSource, order: NaN } }])).toThrow(/order must be finite/);
  });
});

describe("fee strategy hook", () => {
  it("charges each op by its declared rule, so a policy change is data only", () => {
    const strategy = bpsFeeStrategy({ ...NO_FEE_POLICY, open: { kind: "swap-input-bps", bps: 10 }, compound: { kind: "harvest-bps", bps: 10 } });
    expect(strategy.feeFor("open", 1_000_000n)).toBe(1_000n);
    expect(strategy.feeFor("compound", 999n)).toBe(0n);
    expect(strategy.feeFor("claim", 1_000_000n)).toBe(0n);
    expect(strategy.feeFor("open", -5n)).toBe(0n);
    expect(bpsFeeStrategy(NO_FEE_POLICY).feeFor("withdrawUsdc", 10n ** 12n)).toBe(0n);
  });
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { deployTarget, isOrcaDiscoveryEnabled, isOrcaMoneyOpsEnabled, isOrcaPositionsEnabled, ORCA_MONEY_OPS_ENABLED, isByrealMoneyOpsEnabled, BYREAL_MONEY_OPS_ENABLED, isRhcUniv4DiscoveryEnabled, isRhcUniv4TxBuildEnabled, ORCA_DISCOVERY_ENABLED, ORCA_POSITIONS_ENABLED, RHC_UNIV4_DISCOVERY_ENABLED, RHC_UNIV4_TX_BUILD_ENABLED, isRhcUniv4TradingEnabled, RHC_UNIV4_TRADING_ENABLED, isRhcUniv4WalletSigningEnabled, RHC_UNIV4_WALLET_SIGNING_ENABLED, isRhcApr7dEnabled, RHC_APR7D_ENABLED, isMeteoraDlmmDiscoveryEnabled, METEORA_DLMM_DISCOVERY_ENABLED, isMeteoraDlmmTxBuildEnabled, METEORA_DLMM_TX_BUILD_ENABLED, isMeteoraDlmmWalletSigningEnabled, METEORA_DLMM_WALLET_SIGNING_ENABLED } from "./protocol-flags";

describe("ORCA_DISCOVERY_ENABLED", () => {
  it("is a code constant that is OFF in production", () => {
    expect(ORCA_DISCOVERY_ENABLED).toEqual({ production: false, preview: true, development: true });
    expect(Object.isFrozen(ORCA_DISCOVERY_ENABLED)).toBe(true);
    expect(isOrcaDiscoveryEnabled("production")).toBe(false);
    expect(isOrcaDiscoveryEnabled("preview")).toBe(true);
  });
  it("ORCA_POSITIONS_ENABLED is a frozen code constant that is OFF in production", () => {
    expect(ORCA_POSITIONS_ENABLED).toEqual({ production: false, preview: true, development: true });
    expect(Object.isFrozen(ORCA_POSITIONS_ENABLED)).toBe(true);
    expect(isOrcaPositionsEnabled("production")).toBe(false);
    expect(isOrcaPositionsEnabled("preview")).toBe(true);
  });
  it("ORCA_MONEY_OPS_ENABLED is a frozen code constant, ON in production and development, OFF in preview", () => {
    expect(ORCA_MONEY_OPS_ENABLED).toEqual({ production: true, preview: false, development: true });
    expect(Object.isFrozen(ORCA_MONEY_OPS_ENABLED)).toBe(true);
    expect(isOrcaMoneyOpsEnabled("production")).toBe(true);
    expect(isOrcaMoneyOpsEnabled("preview")).toBe(false);
    expect(isOrcaMoneyOpsEnabled("development")).toBe(true);
  });
  it("BYREAL_MONEY_OPS_ENABLED is a frozen code constant, ON in production and development, OFF in preview", () => {
    expect(BYREAL_MONEY_OPS_ENABLED).toEqual({ production: true, preview: false, development: true });
    expect(Object.isFrozen(BYREAL_MONEY_OPS_ENABLED)).toBe(true);
    expect(isByrealMoneyOpsEnabled("production")).toBe(true);
    expect(isByrealMoneyOpsEnabled("preview")).toBe(false);
    expect(isByrealMoneyOpsEnabled("development")).toBe(true);
  });
  it("RHC_UNIV4_DISCOVERY_ENABLED is a frozen code constant, ON in production since the 2026-10-29 launch", () => {
    expect(RHC_UNIV4_DISCOVERY_ENABLED).toEqual({ production: true, preview: true, development: true });
    expect(Object.isFrozen(RHC_UNIV4_DISCOVERY_ENABLED)).toBe(true);
    expect(isRhcUniv4DiscoveryEnabled("production")).toBe(true);
    expect(isRhcUniv4DiscoveryEnabled("preview")).toBe(true);
  });
  it("RHC_UNIV4_TX_BUILD_ENABLED is a frozen code constant, ON in production since the 2026-10-29 launch", () => {
    expect(RHC_UNIV4_TX_BUILD_ENABLED).toEqual({ production: true, preview: true, development: true });
    expect(Object.isFrozen(RHC_UNIV4_TX_BUILD_ENABLED)).toBe(true);
    expect(isRhcUniv4TxBuildEnabled("production")).toBe(true);
    expect(isRhcUniv4TxBuildEnabled("preview")).toBe(true);
  });
  it("RHC_UNIV4_TRADING_ENABLED is a frozen code constant, ON in production since the 2026-10-29 launch", () => {
    expect(RHC_UNIV4_TRADING_ENABLED).toEqual({ production: true, preview: true, development: true });
    expect(Object.isFrozen(RHC_UNIV4_TRADING_ENABLED)).toBe(true);
    expect(isRhcUniv4TradingEnabled("production")).toBe(true);
    expect(isRhcUniv4TradingEnabled("preview")).toBe(true);
  });
  it("RHC_UNIV4_WALLET_SIGNING_ENABLED is ON in production and preview, off in development", () => {
    expect(RHC_UNIV4_WALLET_SIGNING_ENABLED).toEqual({ production: true, preview: true, development: false });
    expect(Object.isFrozen(RHC_UNIV4_WALLET_SIGNING_ENABLED)).toBe(true);
    for (const t of ["production", "preview"] as const) expect(isRhcUniv4WalletSigningEnabled(t)).toBe(true);
    expect(isRhcUniv4WalletSigningEnabled("development")).toBe(false);
  });
  it("Meteora open flags: build and signing OFF in production", () => {
    expect(METEORA_DLMM_TX_BUILD_ENABLED).toEqual({ production: false, preview: true, development: true });
    expect(METEORA_DLMM_WALLET_SIGNING_ENABLED).toEqual({ production: false, preview: true, development: true });
    expect(Object.isFrozen(METEORA_DLMM_TX_BUILD_ENABLED) && Object.isFrozen(METEORA_DLMM_WALLET_SIGNING_ENABLED)).toBe(true);
    expect(isMeteoraDlmmTxBuildEnabled("production")).toBe(false);
    expect(isMeteoraDlmmWalletSigningEnabled("production")).toBe(false);
    expect(isMeteoraDlmmWalletSigningEnabled("preview")).toBe(true);
  });

  it("RHC_APR7D_ENABLED is a frozen code constant, ON in production (PM/LJ 2026-10-30)", () => {
    expect(RHC_APR7D_ENABLED).toEqual({ production: true, preview: true, development: true });
    expect(Object.isFrozen(RHC_APR7D_ENABLED)).toBe(true);
    expect(isRhcApr7dEnabled("production")).toBe(true);
  });

  it("METEORA_DLMM_DISCOVERY_ENABLED is a frozen code constant that is OFF in production", () => {
    expect(METEORA_DLMM_DISCOVERY_ENABLED).toEqual({ production: false, preview: true, development: true });
    expect(Object.isFrozen(METEORA_DLMM_DISCOVERY_ENABLED)).toBe(true);
    expect(isMeteoraDlmmDiscoveryEnabled("production")).toBe(false);
    expect(isMeteoraDlmmDiscoveryEnabled("preview")).toBe(true);
  });
  it("treats anything that is not an explicit Vercel preview/development as production", () => {
    for (const env of [undefined, "", "production", "staging", "PREVIEW"]) expect(deployTarget(env)).toBe("production");
    expect(deployTarget("preview")).toBe("preview");
    expect(deployTarget("development")).toBe("development");
  });
  it("is not driven by a SOFINANCE_* env var", () => {
    const source = readFileSync(join(__dirname, "protocol-flags.ts"), "utf8");
    expect(source.match(/process\.env\.[A-Z_]+/g)).toEqual(["process.env.NEXT_PUBLIC_SOFI_DEPLOY_ENV", "process.env.VERCEL_ENV"]);
  });
});

describe("Raydium discovery is untouched by Orca", () => {
  it("the /api/rwa-pairs feed never imports Orca discovery or the protocol flag", () => {
    for (const file of ["src/lib/rwa-pairs.ts", "src/lib/rwa-store.ts", "src/lib/rwa-postgres-store.ts", "src/app/api/rwa-pairs/route.ts"]) {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/orca|protocol-flags|protocol-pools/i);
    }
  });

  it("the Raydium range-APR path (/api/pool-range-apr) never imports Orca code or the protocol flag", () => {
    for (const file of ["src/lib/pool-range-apr.ts", "src/lib/range-apr/onchain-liquidity.ts", "src/lib/range-apr/raydium-economics.ts", "src/app/api/pool-range-apr/route.ts"]) {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/orca|protocol-flags|protocol-pools/i);
    }
  });

  it("the Raydium position readers never import Orca code or the protocol flag", () => {
    for (const file of ["src/lib/position-performance.ts", "src/lib/position-performance-events.ts", "src/lib/position-range-onchain.ts"]) {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/orca|protocol-flags/i);
    }
  });
});

describe("Raydium and Orca are untouched by Robinhood Chain", () => {
  it("existing feeds and readers never import Robinhood Chain / Uniswap v4 / EVM code", () => {
    for (const file of [
      "src/lib/rwa-pairs.ts", "src/lib/rwa-store.ts", "src/app/api/rwa-pairs/route.ts",
      "src/lib/pool-range-apr.ts", "src/app/api/pool-range-apr/route.ts", "src/lib/dex/orca-whirlpool/pairs.ts", "src/lib/dex/orca-whirlpool/range-apr.ts",
      "src/lib/dex/orca-whirlpool/positions.ts", "src/mcp/tools.ts",
      "src/mcp/tools/positions.ts", "src/mcp/tools/quotes.ts", "src/mcp/tools/open.ts",
      "src/mcp/tools/compound.ts", "src/mcp/tools/withdraw.ts", "src/mcp/tools/rwa.ts",
    ]) {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/rhc|uniswap|rpc-evm|viem/i);
    }
    // rwa-postgres-store holds the RHC feed/roster (migration 0003 + D8 cron); it may mention RHC without importing viem.
  });
});

describe("Raydium, Orca and Robinhood Chain are untouched by Meteora", () => {
  it("existing feeds and readers never import Meteora code", () => {
    for (const file of [
      "src/lib/rwa-pairs.ts", "src/lib/rwa-store.ts", "src/app/api/rwa-pairs/route.ts",
      "src/lib/pool-range-apr.ts", "src/app/api/pool-range-apr/route.ts", "src/lib/dex/orca-whirlpool/pairs.ts", "src/lib/dex/orca-whirlpool/range-apr.ts",
      "src/lib/dex/orca-whirlpool/positions.ts", "src/lib/dex/uniswap-v4-rhc/pools.ts",
    ]) {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/meteora|dlmm/i);
    }
    // rwa-postgres-store is shared across protocols after 0003; Meteora snapshots may land there later.
  });

  it("native Meteora performance/range admission retains METEORA_DLMM_DISCOVERY_ENABLED", async () => {
    const { createDexRegistry } = await import("./dex/registry");
    const { meteoraDlmmModule } = await import("./dex/meteora-dlmm/module");
    const performance = vi.fn(async () => null), range = vi.fn(async () => null);
    const registry = createDexRegistry([{ ...meteoraDlmmModule,
      positionReads: { ...meteoraDlmmModule.positionReads!, performance, range } }]);
    try {
      vi.stubEnv("NEXT_PUBLIC_SOFI_DEPLOY_ENV", "");
      for (const target of ["production", "staging", "", undefined]) {
        vi.stubEnv("VERCEL_ENV", target);
        await expect(registry.readPositionPerformance("meteora-dlmm", "position", {})).rejects.toMatchObject({ code: "UNSUPPORTED" });
        await expect(registry.readPositionRange("meteora-dlmm", "position")).rejects.toMatchObject({ code: "UNSUPPORTED" });
      }
      expect(performance).not.toHaveBeenCalled(); expect(range).not.toHaveBeenCalled();
      vi.stubEnv("VERCEL_ENV", "preview");
      await expect(registry.readPositionPerformance("meteora-dlmm", "position", {})).resolves.toBeNull();
      await expect(registry.readPositionRange("meteora-dlmm", "position")).resolves.toBeNull();
      expect(performance).toHaveBeenCalledOnce(); expect(range).toHaveBeenCalledOnce();
    } finally { vi.unstubAllEnvs(); }
  });
});

describe("deployTarget env resolution", () => {
  it("prefers the build-inlined NEXT_PUBLIC_SOFI_DEPLOY_ENV (client bundles have no VERCEL_ENV)", () => {
    vi.stubEnv("NEXT_PUBLIC_SOFI_DEPLOY_ENV", "preview"); vi.stubEnv("VERCEL_ENV", "");
    expect(deployTarget()).toBe("preview");
    expect(isRhcUniv4WalletSigningEnabled()).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_SOFI_DEPLOY_ENV", "development"); vi.stubEnv("VERCEL_ENV", "production");
    expect(deployTarget()).toBe("development");
    expect(isRhcUniv4WalletSigningEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_SOFI_DEPLOY_ENV", ""); vi.stubEnv("VERCEL_ENV", "");
    expect(deployTarget()).toBe("production");
    vi.unstubAllEnvs();
  });
  it("the legacy Meteora flags stay off in production", () => {
    expect(METEORA_DLMM_DISCOVERY_ENABLED.production).toBe(false);
    expect(METEORA_DLMM_TX_BUILD_ENABLED.production).toBe(false);
    expect(METEORA_DLMM_WALLET_SIGNING_ENABLED.production).toBe(false);
  });
});

import { expect, it, vi } from "vitest";
import { dexRegistry } from "./index";
vi.mock("server-only", () => ({}));
const loaded = vi.hoisted(() => ({ raydium: false, meteora: false, orca: false, byreal: false }));
vi.mock("@/lib/pool-sources/raydium", () => {
  loaded.raydium = true;
  return { raydiumPoolSource: { id: "raydium-clmm" } };
});
vi.mock("@/lib/pool-sources/meteora", () => {
  loaded.meteora = true;
  return { meteoraPoolSource: { id: "meteora-dlmm" } };
});
vi.mock("@/lib/pool-sources/orca", () => {
  loaded.orca = true;
  return { orcaPoolSource: { id: "orca-whirlpool" } };
});
vi.mock("@/lib/pool-sources/byreal", () => {
  loaded.byreal = true;
  return { byrealPoolSource: { id: "byreal-clmm" } };
});

it("loads only the requested cron source, independently of generic HTTP enablement", async () => {
  expect(loaded).toEqual({ raydium: false, meteora: false, orca: false, byreal: false });
  for (const id of ["unknown", "toString", "uniswap-v4-rhc", "rhc-uniswap-v4"]) {
    expect(await dexRegistry.poolSourceFor(id)).toBeNull();
  }
  expect(loaded).toEqual({ raydium: false, meteora: false, orca: false, byreal: false });
  expect(dexRegistry.isDisabled("raydium-clmm", "open")).toBe(true);
  const raydium = await dexRegistry.poolSourceFor("raydium-clmm");
  expect(raydium?.id).toBe("raydium-clmm");
  expect(loaded).toEqual({ raydium: true, meteora: false, orca: false, byreal: false });
  const sources = await dexRegistry.poolSources();
  expect(sources.map(source => source.id)).toEqual(["raydium-clmm", "meteora-dlmm", "orca-whirlpool", "byreal-clmm"]);
  expect(loaded).toEqual({ raydium: true, meteora: true, orca: true, byreal: true });
  expect(Object.isFrozen(sources)).toBe(true);
  expect(sources[0]).toBe(raydium);
  expect(sources[1]).toBe(await dexRegistry.poolSourceFor("meteora-dlmm"));
  expect(sources[2]).toBe(await dexRegistry.poolSourceFor("orca-whirlpool"));
  expect(sources[3]).toBe(await dexRegistry.poolSourceFor("byreal-clmm"));
});

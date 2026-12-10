import { expect, it, vi } from "vitest";
import { dexRegistry } from "./index";
vi.mock("server-only", () => ({}));
const loaded = vi.hoisted(() => ({ raydium: false, meteora: false, orca: false }));
vi.mock("@/lib/dex/raydium-clmm/pool-source", () => {
  loaded.raydium = true;
  return { raydiumPoolSource: { id: "raydium-clmm" } };
});
vi.mock("@/lib/dex/meteora-dlmm/pool-source", () => {
  loaded.meteora = true;
  return { meteoraPoolSource: { id: "meteora-dlmm" } };
});
vi.mock("@/lib/dex/orca-whirlpool/pool-source", () => {
  loaded.orca = true;
  return { orcaPoolSource: { id: "orca-whirlpool" } };
});

it("loads only the requested cron source, independently of generic HTTP enablement", async () => {
  expect(loaded).toEqual({ raydium: false, meteora: false, orca: false });
  for (const id of ["unknown", "toString", "uniswap-v4-rhc", "rhc-uniswap-v4"]) {
    expect(await dexRegistry.poolSourceFor(id)).toBeNull();
  }
  expect(loaded).toEqual({ raydium: false, meteora: false, orca: false });
  expect(dexRegistry.isDisabled("raydium-clmm", "open")).toBe(true);
  const raydium = await dexRegistry.poolSourceFor("raydium-clmm");
  expect(raydium?.id).toBe("raydium-clmm");
  expect(loaded).toEqual({ raydium: true, meteora: false, orca: false });
  const sources = await dexRegistry.poolSources();
  expect(sources.map(source => source.id)).toEqual(["raydium-clmm", "meteora-dlmm", "orca-whirlpool"]);
  expect(loaded).toEqual({ raydium: true, meteora: true, orca: true });
  expect(Object.isFrozen(sources)).toBe(true);
  expect(sources[0]).toBe(raydium);
  expect(sources[1]).toBe(await dexRegistry.poolSourceFor("meteora-dlmm"));
  expect(sources[2]).toBe(await dexRegistry.poolSourceFor("orca-whirlpool"));
});

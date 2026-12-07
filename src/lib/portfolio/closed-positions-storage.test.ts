import { describe, expect, it } from "vitest";
import {
  loadIncludedClosedPositions,
  saveIncludedClosedPositions,
  toggleClosedPositionInclusion,
} from "./closed-positions-storage";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(key) { return map.has(String(key)) ? map.get(String(key))! : null; },
    key(index) { return [...map.keys()][index] ?? null; },
    removeItem(key) { map.delete(String(key)); },
    setItem(key, value) { map.set(String(key), String(value)); },
  };
}

describe("closed-positions-storage", () => {
  it("loadIncludedClosedPositions returns empty set for new wallet", () => {
    const storage = memoryStorage();
    const included = loadIncludedClosedPositions(storage, "wallet1");
    expect(included.size).toBe(0);
  });

  it("saveIncludedClosedPositions and loadIncludedClosedPositions round-trip", () => {
    const storage = memoryStorage();
    const wallet = "wallet1";
    const positions = new Set(["raydium-clmm:pos1", "meteora-dlmm:pos2"]);
    
    saveIncludedClosedPositions(storage, wallet, positions);
    const loaded = loadIncludedClosedPositions(storage, wallet);
    
    expect(loaded).toEqual(positions);
  });

  it("toggleClosedPositionInclusion adds position when not included", () => {
    const storage = memoryStorage();
    const wallet = "wallet1";
    const positionKey = "raydium-clmm:pos1";
    
    const included = toggleClosedPositionInclusion(storage, wallet, positionKey);
    
    expect(included.has(positionKey)).toBe(true);
    const loaded = loadIncludedClosedPositions(storage, wallet);
    expect(loaded.has(positionKey)).toBe(true);
  });

  it("toggleClosedPositionInclusion removes position when already included", () => {
    const storage = memoryStorage();
    const wallet = "wallet1";
    const positionKey = "raydium-clmm:pos1";
    
    // Add it first
    saveIncludedClosedPositions(storage, wallet, new Set([positionKey]));
    
    // Toggle to remove
    const included = toggleClosedPositionInclusion(storage, wallet, positionKey);
    
    expect(included.has(positionKey)).toBe(false);
    const loaded = loadIncludedClosedPositions(storage, wallet);
    expect(loaded.has(positionKey)).toBe(false);
  });

  it("stores positions separately per wallet", () => {
    const storage = memoryStorage();
    const wallet1 = "wallet1";
    const wallet2 = "wallet2";
    const pos1 = "raydium-clmm:pos1";
    const pos2 = "meteora-dlmm:pos2";
    
    saveIncludedClosedPositions(storage, wallet1, new Set([pos1]));
    saveIncludedClosedPositions(storage, wallet2, new Set([pos2]));
    
    const loaded1 = loadIncludedClosedPositions(storage, wallet1);
    const loaded2 = loadIncludedClosedPositions(storage, wallet2);
    
    expect(loaded1.has(pos1)).toBe(true);
    expect(loaded1.has(pos2)).toBe(false);
    expect(loaded2.has(pos1)).toBe(false);
    expect(loaded2.has(pos2)).toBe(true);
  });

  it("handles invalid JSON gracefully", () => {
    const storage = memoryStorage();
    storage.setItem("sofinance:closed-positions-included:wallet1", "invalid json");
    
    const loaded = loadIncludedClosedPositions(storage, "wallet1");
    expect(loaded.size).toBe(0);
  });

  it("filters out non-string values", () => {
    const storage = memoryStorage();
    storage.setItem("sofinance:closed-positions-included:wallet1", JSON.stringify(["valid", 123, null, "also-valid"]));
    
    const loaded = loadIncludedClosedPositions(storage, "wallet1");
    expect(loaded.size).toBe(2);
    expect(loaded.has("valid")).toBe(true);
    expect(loaded.has("also-valid")).toBe(true);
  });

  it("handles storage errors gracefully", () => {
    const errorStorage: Storage = {
      length: 0,
      clear() {},
      getItem() { throw new Error("Storage unavailable"); },
      key() { return null; },
      removeItem() {},
      setItem() { throw new Error("Storage unavailable"); },
    };
    
    const loaded = loadIncludedClosedPositions(errorStorage, "wallet1");
    expect(loaded.size).toBe(0);
    
    // Should not throw
    expect(() => saveIncludedClosedPositions(errorStorage, "wallet1", new Set(["pos1"]))).not.toThrow();
    expect(() => toggleClosedPositionInclusion(errorStorage, "wallet1", "pos1")).not.toThrow();
  });
});

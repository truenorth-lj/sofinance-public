import { describe, expect, it } from "vitest";
import { FIRST_CLICK_DIR } from "@/lib/unified-pools/model";
import { customTvlValue, nextSort, tvlPresetLabel } from "./unified-pools-panel-model";

describe("unified pools panel model", () => {
  it("labels TVL presets in $, $k and $M", () => {
    expect(tvlPresetLabel(500)).toBe("$500");
    expect(tvlPresetLabel(5_000)).toBe("$5k");
    expect(tvlPresetLabel(50_000)).toBe("$50k");
    expect(tvlPresetLabel(2_000_000)).toBe("$2M");
  });

  it("reads a custom minimum TVL and rejects empty, negative or non-numeric text", () => {
    expect(customTvlValue("25000")).toBe(25000);
    expect(customTvlValue("$25,000")).toBe(25000);
    expect(customTvlValue(" 0 ")).toBe(0);
    expect(customTvlValue("")).toBeNull();
    expect(customTvlValue("   ")).toBeNull();
    expect(customTvlValue("-5")).toBeNull();
    expect(customTvlValue("abc")).toBeNull();
  });

  it("flips the direction on the same column and starts a new column at its first-click direction", () => {
    expect(nextSort({ key: "tvl", dir: "desc" }, "tvl")).toEqual({ key: "tvl", dir: "asc" });
    expect(nextSort({ key: "tvl", dir: "asc" }, "tvl")).toEqual({ key: "tvl", dir: "desc" });
    expect(nextSort({ key: "tvl", dir: "asc" }, "name")).toEqual({ key: "name", dir: FIRST_CLICK_DIR.name });
    expect(nextSort({ key: "name", dir: "asc" }, "apr7d")).toEqual({ key: "apr7d", dir: FIRST_CLICK_DIR.apr7d });
  });
});

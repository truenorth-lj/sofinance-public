import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("shared PositionSelect usage", () => {
  it("uses the unified All positions entry; no NFT-mint lookup on /app", () => {
    // SelectedApp plus the portfolio pieces it composes.
    const app = [
      "src/components/selected-app.tsx",
      "src/components/portfolio/all-positions-section.tsx",
      "src/components/portfolio/position-tool-dialog.tsx",
      "src/components/portfolio/raydium-add-tool.tsx",
      "src/components/portfolio/position-detail-dialog.tsx",
      "src/components/portfolio/selected-app-model.ts",
      "src/components/portfolio/use-selected-app-state.ts",
    ]
      .map((file) => readFileSync(resolve(file), "utf8"))
      .join("\n");
    // The performance panel plus the picker card it composes.
    const perf = ["src/components/position-performance-panel.tsx", "src/components/position-performance/position-picker-section.tsx"]
      .map((file) => readFileSync(resolve(file), "utf8"))
      .join("\n");
    // All positions is the only picker: the Compound fees tab no longer carries its own dropdown.
    expect(app).not.toContain("GroupedPositionSelect");
    expect(app).not.toContain('id="compound-position"');
    expect(app).toContain("all-positions-heading");
    expect(readFileSync(resolve("src/components/portfolio/portfolio-rows.tsx"), "utf8")).toContain("position-fallback-select");
    expect(perf).toContain("<PositionSelect");
    expect(perf).not.toContain("Look up another position by NFT mint");
    expect(app).not.toContain("ticks {item.tickLower}");
    expect(perf).not.toContain("ticks {item.tickLower}");
  });
});

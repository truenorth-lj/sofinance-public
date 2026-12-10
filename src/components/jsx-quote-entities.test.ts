import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const quotedFiles = [
  "src/components/selected-app.tsx",
  "src/components/portfolio/all-positions-section.tsx",
  "src/components/portfolio/position-tool-dialog.tsx",
  "src/components/portfolio/raydium-add-tool.tsx",
  "src/components/portfolio/position-detail-dialog.tsx",
  "src/components/compound-panel.tsx",
  "src/components/add-liquidity-section.tsx",
];

describe("JSX quote entities", () => {
  it("does not leave literal HTML quote entities in user-facing copy", () => {
    for (const file of quotedFiles) {
      const src = readFileSync(resolve(file), "utf8");
      expect(src, file).not.toContain("&quot;");
      expect(src, file).not.toContain("&amp;");
      expect(src, file).not.toContain("&#39;");
    }
  });

  it("uses the one positions empty state without setup or extension warnings", () => {
    const src = ["src/components/selected-app.tsx", "src/components/portfolio/all-positions-section.tsx"]
      .map((file) => readFileSync(resolve(file), "utf8"))
      .join("\n");
    expect(src).toContain("PositionsEmptyState");
    expect(src).not.toContain("Reown Project ID");
    expect(src).not.toContain("Wallet extensions not detected");
  });

});

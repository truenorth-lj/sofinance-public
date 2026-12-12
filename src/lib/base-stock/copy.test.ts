import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { englishCopyViolations } from "@/i18n/lint/copy-rules";

const root = path.resolve(import.meta.dirname);

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const file = path.join(directory, name);
    return (name.endsWith(".ts") || name.endsWith(".tsx")) && !name.includes(".test.") ? [file] : [];
  });
}

describe("base stock copy", () => {
  it("keeps the approved risk line and no other banned wording", () => {
    const paths = [
      ...files(root),
      ...files(path.resolve(root, "../../components/base-demo")),
      ...files(path.resolve(root, "../../mcp/tools")),
      path.resolve(root, "../../app/[locale]/base-demo/page.tsx"),
      path.resolve(root, "../../app/api/base-stock/pools/route.ts"),
      path.resolve(root, "../../app/api/base-stock/range/route.ts"),
      path.resolve(root, "../../app/api/base-stock/tx/route.ts"),
    ];
    const relevant = paths.filter((file) => file.includes(`${path.sep}base-stock${path.sep}`) || file.endsWith(`${path.sep}base-stock.ts`) || file.includes(`${path.sep}base-demo${path.sep}`));
    expect(relevant.length).toBeGreaterThan(3);
    for (const file of relevant) {
      const text = readFileSync(file, "utf8").replaceAll("Fees not guaranteed", "");
      expect(englishCopyViolations(text), file).toEqual([]);
      expect(text, file).not.toMatch(/auto-rebalance|open source|\bAPY\b|\byield\b|\bearn(?:s|ed|ing)?\b|backtest/i);
    }
  });
});

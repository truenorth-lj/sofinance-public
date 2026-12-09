import { describe, expect, it } from "vitest";
import { chineseCopyViolations, englishCopyViolations } from "@/i18n/lint/copy-rules";
import { formatSigFigs } from "./format-price";
import { healthHintText, nearEdgeHint, outOfRangeHint, rebalanceLabel, suggestedRangeHint } from "./hint-copy";

describe("formatSigFigs", () => {
  it("keeps four significant figures without trailing extras or scientific notation", () => {
    expect(formatSigFigs(0.9)).toBe("0.9000");
    expect(formatSigFigs(0.9)).not.toBe("0.90000");
    expect(formatSigFigs(0.95)).toBe("0.9500");
    expect(formatSigFigs(1.05)).toBe("1.050");
    expect(formatSigFigs(1.08)).toBe("1.080");
    expect(formatSigFigs(0.98123)).toBe("0.9812");
    expect(formatSigFigs(1.02456)).toBe("1.025");
    expect(formatSigFigs(98500)).toBe("98500");
    expect(formatSigFigs(0.000012345)).toBe("0.00001234");
    expect(formatSigFigs(0)).toBe("0");
  });
});

describe("outOfRangeHint", () => {
  const price = 0.9;
  const lower = 0.95;
  const upper = 1.05;

  it("names the price and which side, in English and Simplified Chinese", () => {
    expect(outOfRangeHint("en", "below", price, lower, upper)).toBe("Price 0.9000 is below your range (0.9500–1.050)");
    expect(outOfRangeHint("en", "above", 1.08, 0.95, 1.05)).toBe("Price 1.080 is above your range (0.9500–1.050)");
    expect(outOfRangeHint("zh-hans", "below", price, lower, upper)).toBe("价格 0.9000 低于你的范围（0.9500–1.050）");
    expect(outOfRangeHint("zh-hans", "above", price, lower, upper)).toBe("价格 0.9000 高于你的范围（0.9500–1.050）");
  });

  it("keeps Simplified catalog copy clean", () => {
    const simplified = outOfRangeHint("zh-hans", "below", price, lower, upper);
    expect(chineseCopyViolations(simplified)).toEqual([]);
    expect(englishCopyViolations(outOfRangeHint("en", "above", price, lower, upper))).toEqual([]);
  });
});

describe("near-edge and suggested range copy", () => {
  it("says the percent is a share of the range width", () => {
    expect(nearEdgeHint("en", "above", 12)).toBe("Near the upper edge (12.0% of the range width)");
    expect(nearEdgeHint("en", "below", 8.04)).toBe("Near the lower edge (8.0% of the range width)");
    expect(nearEdgeHint("zh-hans", "above", 12)).toBe("接近范围上沿（占范围宽度的 12.0%）");
    expect(nearEdgeHint("zh-hans", "below", 8)).toBe("接近范围下沿（占范围宽度的 8.0%）");
    expect(englishCopyViolations(nearEdgeHint("en", "above", 12))).toEqual([]);
    expect(chineseCopyViolations(nearEdgeHint("zh-hans", "above", 12))).toEqual([]);
  });

  it("uses the catalog for the suggested range and the rebalance label", () => {
    expect(suggestedRangeHint("en", 0.99, 1.02)).toBe("Suggested range: 0.9900–1.020");
    expect(suggestedRangeHint("zh-hans", 0.99, 1.02)).toBe("建议范围：0.9900–1.020");
    expect(rebalanceLabel("en")).toBe("Rebalance");
    expect(rebalanceLabel("zh-hans")).toBe("调整范围");
    expect(healthHintText("zh-hans", {
      type: "near-edge-above",
      reason: "english fallback",
      context: { distancePct: 12 },
    })).toContain("范围宽度");
  });
});

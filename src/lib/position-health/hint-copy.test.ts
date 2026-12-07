import { describe, expect, it } from "vitest";
import { chineseCopyViolations, englishCopyViolations } from "@/i18n/lint/copy-rules";
import { formatSigFigs } from "./format-price";
import { outOfRangeHint } from "./hint-copy";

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

  it("names the price and which side, in English, Simplified, and Traditional", () => {
    expect(outOfRangeHint("en", "below", price, lower, upper)).toBe("Price 0.9000 is below your range (0.9500–1.050)");
    expect(outOfRangeHint("en", "above", 1.08, 0.95, 1.05)).toBe("Price 1.080 is above your range (0.9500–1.050)");
    expect(outOfRangeHint("zh-hans", "below", price, lower, upper)).toBe("价格 0.9000 低于你的范围（0.9500–1.050）");
    expect(outOfRangeHint("zh-hans", "above", price, lower, upper)).toBe("价格 0.9000 高于你的范围（0.9500–1.050）");
    expect(outOfRangeHint("zh-hant", "below", price, lower, upper)).toBe("價格 0.9000 低於你的範圍（0.9500–1.050）");
    expect(outOfRangeHint("zh-hant", "above", price, lower, upper)).toBe("價格 0.9000 高於你的範圍（0.9500–1.050）");
  });

  it("keeps Simplified catalog copy clean and Traditional out of that catalog", () => {
    const simplified = outOfRangeHint("zh-hans", "below", price, lower, upper);
    const traditional = outOfRangeHint("zh-hant", "below", price, lower, upper);
    expect(chineseCopyViolations(simplified)).toEqual([]);
    expect(englishCopyViolations(outOfRangeHint("en", "above", price, lower, upper))).toEqual([]);
    expect(chineseCopyViolations(traditional).some((hit) => hit.rule === "Traditional character")).toBe(true);
  });
});

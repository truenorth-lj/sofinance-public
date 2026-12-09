import { describe, expect, it } from "vitest";
import { chineseCopyViolations, englishCopyViolations } from "@/i18n/lint/copy-rules";
import { HISTORICAL_STRATEGY_LOCALES, historicalStrategyCopy } from "./historical-strategy-copy";

function texts(locale: string): string[] {
  const copy = historicalStrategyCopy(locale);
  return [
    copy.label, copy.explain, copy.windowLabel("7"), copy.windowLabel("30"),
    copy.inRangeShare("82", "7"), copy.unavailable, copy.sameBand("Tight, Standard"), copy.outsideBand, copy.binCap,
  ];
}

describe("historical strategy copy", () => {
  it("has en and zh-Hans, and the English sentence matches the public example", () => {
    expect(HISTORICAL_STRATEGY_LOCALES).toEqual(["en", "zh-hans"]);
    expect(historicalStrategyCopy("en").inRangeShare("82", "7")).toBe("In range 82% of the past 7 days");
    expect(historicalStrategyCopy("zh-hans").inRangeShare("82", "7")).toContain("82%");
    expect(historicalStrategyCopy("zh-hant").label).toBe(historicalStrategyCopy("en").label);
  });

  it("keeps banned words out of every language, and Simplified free of Traditional characters", () => {
    for (const text of texts("en")) expect(englishCopyViolations(text), text).toEqual([]);
    for (const text of texts("zh-hans")) expect(chineseCopyViolations(text), text).toEqual([]);
  });
});

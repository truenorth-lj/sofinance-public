import { describe, expect, it } from "vitest";
import { chineseCopyViolations, englishCopyViolations } from "@/i18n/lint/copy-rules";
import { historicalCoverageHint, suggestionBasisHint } from "./hint-copy";

const BASES = ["apr-optimized", "median", "market", "market-outside-history"] as const;

describe("suggested range basis copy", () => {
  it("says how each suggestion was chosen, in English and Simplified Chinese", () => {
    expect(suggestionBasisHint("en", { basis: "apr-optimized", historyDays: 30 })).toBe(
      "Centered on the 30-day median price, with the width that had the highest estimated fees (estimate, not a prediction)",
    );
    expect(suggestionBasisHint("en", { basis: "median", historyDays: 9 })).toBe("Centered on the 9-day median price");
    expect(suggestionBasisHint("en", { basis: "market" })).toBe("Based on the current market price (price history not available)");
    expect(suggestionBasisHint("zh-hans", { basis: "apr-optimized", historyDays: 30 })).toBe(
      "以近 30 天价格中位数为中心，宽度取估算手续费最高的区间（估算，非预测）",
    );
    expect(suggestionBasisHint("zh-hans", { basis: "median", historyDays: 9 })).toBe("以近 9 天价格中位数为中心");
    expect(suggestionBasisHint("zh-hans", { basis: "market" })).toBe("依当前市价估算（暂无价格历史）");
  });

  it("says when the current price is outside the history, and when the band was stretched to it", () => {
    expect(suggestionBasisHint("en", { basis: "market-outside-history", historyDays: 10 })).toBe(
      "The current price is outside the last 10 days' range, so this is based on the current price",
    );
    expect(suggestionBasisHint("zh-hans", { basis: "market-outside-history", historyDays: 10 })).toBe(
      "当前价格已超出近 10 天的价格范围，因此依当前价格估算",
    );
    expect(suggestionBasisHint("en", { basis: "median", historyDays: 9, widenedToMarket: true })).toBe(
      "Centered on the 9-day median price · Widened to include the current price",
    );
    expect(suggestionBasisHint("zh-hans", { basis: "apr-optimized", historyDays: 30, widenedToMarket: true })).toContain("已扩宽至包含当前价格");
  });

  it("states the coverage over the days of history", () => {
    expect(historicalCoverageHint("en", 92.4, 29)).toBe("Would have covered 92% of the last 29 days of prices");
    expect(historicalCoverageHint("zh-hans", 92.4, 29)).toBe("过去 29 天的价格中，约 92% 会落在此范围内");
  });

  it("passes the public copy rules (no banned words) in both locales", () => {
    for (const basis of BASES) {
      for (const widenedToMarket of [false, true]) {
        expect(englishCopyViolations(suggestionBasisHint("en", { basis, historyDays: 30, widenedToMarket }))).toEqual([]);
        expect(chineseCopyViolations(suggestionBasisHint("zh-hans", { basis, historyDays: 30, widenedToMarket }))).toEqual([]);
      }
    }
    expect(englishCopyViolations(historicalCoverageHint("en", 90, 30))).toEqual([]);
    expect(chineseCopyViolations(historicalCoverageHint("zh-hans", 90, 30))).toEqual([]);
  });
});

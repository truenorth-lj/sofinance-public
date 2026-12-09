import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "@/i18n/locale-context";
import type { HealthFinding } from "@/lib/position-health/assess";
import { PositionHealthHint } from "./position-health-hint";

const finding = {
  type: "out-of-range-above",
  severity: "critical",
  reason: "Price 1.080 is above your range (0.9812–1.025)",
  context: { marketPrice: 1.08, lower: 0.98123, upper: 1.02456 },
  suggestedRange: { tickLower: -20, tickUpper: 20, priceLower: 0.99, priceUpper: 1.02, basis: "market" },
} as HealthFinding;

describe("PositionHealthHint", () => {
  it("renders the zh-Hans catalog sentence and the suggested range", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider locale="zh-hans">
        <PositionHealthHint finding={finding} compact />
      </LocaleProvider>,
    );
    expect(html).toContain("价格 1.080 高于你的范围（0.9812–1.025）");
    expect(html).toContain("建议范围：0.9900–1.020");
    expect(html).toContain("data-testid=\"position-health-suggested-range\"");
  });

  it("says the suggestion rests on the 30-day median, with the days covered, in both locales", () => {
    const history = {
      ...finding,
      suggestedRange: {
        ...finding.suggestedRange!, basis: "apr-optimized", historyDays: 29, historicalCoverage: 0.92, centerPrice: 1.0003,
      },
    } as HealthFinding;
    const en = renderToStaticMarkup(<LocaleProvider locale="en"><PositionHealthHint finding={history} compact /></LocaleProvider>);
    expect(en).toContain("Centered on the 29-day median price, with the width that had the highest estimated fees (estimate, not a prediction)");
    expect(en).toContain("Would have covered 92% of the last 29 days of prices");
    const zh = renderToStaticMarkup(<LocaleProvider locale="zh-hans"><PositionHealthHint finding={history} /></LocaleProvider>);
    expect(zh).toContain("以近 29 天价格中位数为中心，宽度取估算手续费最高的区间（估算，非预测）");
    expect(zh).toContain("过去 29 天的价格中，约 92% 会落在此范围内");
    expect(zh).toContain("data-testid=\"position-health-suggested-basis\"");
  });

  it("labels a market-price suggestion as such and shows no coverage line", () => {
    const html = renderToStaticMarkup(<LocaleProvider locale="en"><PositionHealthHint finding={finding} compact /></LocaleProvider>);
    expect(html).toContain("Based on the current market price (price history not available)");
    expect(html).not.toContain("Would have covered");
  });

  it("renders the near-edge percent as a share of the range width", () => {
    const near = {
      type: "near-edge-below",
      severity: "warning",
      reason: "english",
      context: { distancePct: 8 },
    } as HealthFinding;
    const html = renderToStaticMarkup(
      <LocaleProvider locale="en">
        <PositionHealthHint finding={near} compact />
      </LocaleProvider>,
    );
    expect(html).toContain("Near the lower edge (8.0% of the range width)");
  });
});

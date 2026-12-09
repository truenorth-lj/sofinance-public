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
  suggestedRange: { tickLower: -20, tickUpper: 20, priceLower: 0.99, priceUpper: 1.02 },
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

import { describe, expect, it } from "vitest";
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import { OPEN_COPY } from "@/lib/open-copy";
import { historicalStrategyCopy } from "@/lib/range-apr/historical-strategy-copy";
import { payloadFixture, payloadWithAprs } from "@/lib/range-apr/payload.fixture";
import {
  formatBandPrice, formatDepositUsd, headlineView, pickerDetails, pickerEstimates, pricedPickerPayload,
} from "./range-preset-picker-model";

const copy = OPEN_COPY.en.picker;
const historyCopy = historicalStrategyCopy("en");
const base = { presets: OPEN_RANGE_UI_PRESETS, minPrice: "", maxPrice: "", quotedRange: null };

describe("range preset picker view model", () => {
  it("formats band prices and deposit labels", () => {
    expect(formatBandPrice(1.000543)).toBe("1.0005");
    expect(formatBandPrice(123.456)).toBe("123.46");
    expect(formatBandPrice(Number.NaN)).toBe("");
    expect(formatDepositUsd(5.5)).toBe("$5.5");
    expect(formatDepositUsd(25_000.4)).toBe("$25,000");
    expect(formatDepositUsd(Number.NaN)).toBe("$1,000");
  });

  it("drops presets behind a venue cap and keeps the served payload otherwise", () => {
    const served = payloadWithAprs({ micro: 50, tight: 40, standard: 30, wide: 20 });
    expect(pricedPickerPayload(null, 100, {})).toBeNull();
    const capped = pricedPickerPayload(served, null, { wide: "meteora-bin-cap" });
    expect(capped?.presets.map((item) => item.id)).not.toContain("wide");
    expect(pricedPickerPayload(served, null, { wide: "" })?.presets.map((item) => item.id)).toContain("wide");
  });

  it("falls back to Best when the selected preset is not in the row, and marks the $1,000 preview", () => {
    const data = pricedPickerPayload(payloadWithAprs({ micro: 50, tight: 40, standard: 30, wide: 20 }), null, { wide: "meteora-bin-cap" });
    const shown = OPEN_RANGE_UI_PRESETS.filter((item) => item.id !== "wide");
    const hidden = pickerEstimates({ ...base, presets: shown, data, selected: "wide" });
    expect(hidden.best?.id).toBe("micro");
    expect(hidden.hiddenSelection).toBe(true);
    expect(hidden.preview).toBe(true);
    const custom = pickerEstimates({ ...base, data, selected: "custom", capitalUsd: 250 });
    expect(custom.hiddenSelection).toBe(false);
    expect(custom.preview).toBe(false);
    expect(pickerEstimates({ ...base, data: null, selected: "standard" }).best).toBeNull();
  });

  it("groups widths that share a historical band and flags a market price outside the band", () => {
    const data = payloadFixture();
    const estimates = pickerEstimates({ ...base, data, selected: "tight" });
    const band = { priceLower: 0.999, priceUpper: 1.001, tickLower: -10, tickUpper: 10 };
    const details = pickerDetails({
      data, presets: OPEN_RANGE_UI_PRESETS, selected: "tight", sameAssetStrategy: "historical-average",
      sameAssetContext: { marketPriceBPerA: 1.01, premiumBps: 5, tickSpacing: 1 },
      displayBands: { tight: band, micro: band }, unavailable: {}, estimates, copy, historyCopy,
    });
    expect(details.band("tight")).toBe("0.9990–1.0010");
    expect(details.sameBandNote).toBe(historyCopy.sameBand("Tight, Micro"));
    expect(details.marketOutside).toBe(true);
    const plain = pickerDetails({
      data, presets: OPEN_RANGE_UI_PRESETS, selected: "tight", sameAssetStrategy: "market-centered",
      sameAssetContext: null, displayBands: { tight: band, micro: band }, unavailable: {}, estimates, copy, historyCopy,
    });
    expect(plain.sameBandNote).toBeNull();
    expect(plain.marketOutside).toBe(false);
    expect(plain.band("tight")).not.toBe("0.9990–1.0010");
  });

  it("explains the headline for loading, error and incomplete custom ranges", () => {
    expect(headlineView({ status: "loading" }, null, true, null, copy)).toEqual({ value: copy.estimating, estimated: false, detail: null });
    expect(headlineView({ status: "error", message: "x" }, null, true, null, copy).detail).toBe(copy.estimateError);
    const data = payloadFixture();
    const selection = pickerEstimates({ ...base, data, selected: "custom" }).selection;
    expect(headlineView({ status: "ready", data }, data, true, selection, copy)).toEqual({ value: "—", estimated: false, detail: copy.enterMinMax });
  });
});

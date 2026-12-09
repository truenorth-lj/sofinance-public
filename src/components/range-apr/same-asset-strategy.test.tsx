// @vitest-environment happy-dom
/* eslint-disable react/no-children-prop */

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/locale-context";
import { RangePresetPicker } from "./range-preset-picker";
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import type { HourlyClose } from "@/lib/range-apr/historical-coverage";
import type { SameAssetPairContext } from "@/lib/range-apr/same-asset-presets";
import { useSameAssetStrategy } from "@/lib/range-apr/use-same-asset-strategy";
import { payloadFixture } from "@/lib/range-apr/payload.fixture";

// Mock context for SPCX/SPCXx with ~5.4 bps premium
const SPCX_CONTEXT: SameAssetPairContext = {
  marketPriceBPerA: 1.00054,
  fairPriceBPerA: 1,
  premiumBps: 5.4,
  tickSpacing: 1, // CLMM tick spacing
  decimalsA: 6,
  decimalsB: 6,
  tickCurrent: 54,
  sqrtPriceX64: "18446744073710000000",
  wrappedSide: "B",
  plainSymbol: "SPCX",
  wrappedSymbol: "SPCXx",
};

// Meteora DLMM context (bin spacing = 1 bps)
const METEORA_CONTEXT: SameAssetPairContext = {
  ...SPCX_CONTEXT,
  tickSpacing: 10, // Meteora bins
};

describe("Same-asset strategy selection", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("market-centered strategy sets tight range around market price (CLMM)", () => {
    const onMinPrice = vi.fn();
    const onMaxPrice = vi.fn();

    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "tight",
        onSelect: vi.fn(),
        minPrice: "",
        maxPrice: "",
        onMinPrice,
        onMaxPrice,
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        capitalUsd: null,
        showCustom: false,
        sameAssetContext: SPCX_CONTEXT,
      }) as ReactNode }));
    });

    const button = container.querySelector('[data-testid="same-asset-strategy-market-centered"]') as HTMLButtonElement;
    expect(button).toBeTruthy();

    act(() => { button?.click(); });

    expect(onMinPrice).toHaveBeenCalled();
    expect(onMaxPrice).toHaveBeenCalled();

    const minPrice = Number(onMinPrice.mock.calls.at(-1)?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls.at(-1)?.[0]);

    // Market-centered tight (±5 bps around 1.00054)
    expect(minPrice).toBeCloseTo(1.00054 * 0.9995, 4);
    expect(maxPrice).toBeCloseTo(1.00054 * 1.0005, 4);
  });

  it("fair-centered strategy sets tight range around 1:1 (CLMM)", () => {
    const onMinPrice = vi.fn();
    const onMaxPrice = vi.fn();

    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "tight",
        onSelect: vi.fn(),
        minPrice: "",
        maxPrice: "",
        onMinPrice,
        onMaxPrice,
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        capitalUsd: null,
        showCustom: false,
        sameAssetContext: SPCX_CONTEXT,
      }) as ReactNode }));
    });

    const button = container.querySelector('[data-testid="same-asset-strategy-fair-centered"]') as HTMLButtonElement;
    act(() => { button!.click(); });

    const minPrice = Number(onMinPrice.mock.calls.at(-1)?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls.at(-1)?.[0]);

    // Fair-centered tight (±5 bps around 1.0000)
    expect(minPrice).toBeCloseTo(1.0 * 0.9995, 4);
    expect(maxPrice).toBeCloseTo(1.0 * 1.0005, 4);
  });

  it("cover-both strategy spans fair and market with buffer (CLMM)", () => {
    const onMinPrice = vi.fn();
    const onMaxPrice = vi.fn();

    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "tight",
        onSelect: vi.fn(),
        minPrice: "",
        maxPrice: "",
        onMinPrice,
        onMaxPrice,
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        capitalUsd: null,
        showCustom: false,
        sameAssetContext: SPCX_CONTEXT,
      }) as ReactNode }));
    });

    const button = container.querySelector('[data-testid="same-asset-strategy-cover-both"]') as HTMLButtonElement;
    act(() => { button!.click(); });

    const minPrice = Number(onMinPrice.mock.calls.at(-1)?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls.at(-1)?.[0]);

    // Cover-both: spans 1.0000 to 1.00054 plus ±5 bps buffer
    expect(minPrice).toBeLessThan(1.0);
    expect(maxPrice).toBeGreaterThan(1.00054);
    expect(maxPrice - minPrice).toBeGreaterThan(0.001); // Wider than tight
  });

  it("aligns a wider tick spacing on the CLMM grid (bin venues do not use these ticks)", () => {
    const onMinPrice = vi.fn();
    const onMaxPrice = vi.fn();

    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "tight",
        onSelect: vi.fn(),
        minPrice: "",
        maxPrice: "",
        onMinPrice,
        onMaxPrice,
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        capitalUsd: null,
        showCustom: false,
        sameAssetContext: METEORA_CONTEXT,
      }) as ReactNode }));
    });

    const button = container.querySelector('[data-testid="same-asset-strategy-market-centered"]') as HTMLButtonElement;
    act(() => { button?.click(); });

    const minPrice = Number(onMinPrice.mock.calls.at(-1)?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls.at(-1)?.[0]);

    // Should be aligned to tickSpacing=10 (Meteora bins)
    // Tick alignment may cause slightly wider ranges
    expect(minPrice).toBeGreaterThan(0.999);
    expect(minPrice).toBeLessThan(1.001);
    expect(maxPrice).toBeGreaterThan(1.001);
    expect(maxPrice).toBeLessThan(1.003);
  });

  it("strategy buttons are disabled when custom range is selected", () => {
    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "custom",
        onSelect: vi.fn(),
        minPrice: "0.995",
        maxPrice: "1.005",
        onMinPrice: vi.fn(),
        onMaxPrice: vi.fn(),
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        capitalUsd: null,
        showCustom: true,
        sameAssetContext: SPCX_CONTEXT,
      }) as ReactNode }));
    });

    const marketBtn = container.querySelector('[data-testid="same-asset-strategy-market-centered"]') as HTMLButtonElement;
    const fairBtn = container.querySelector('[data-testid="same-asset-strategy-fair-centered"]') as HTMLButtonElement;
    const coverBtn = container.querySelector('[data-testid="same-asset-strategy-cover-both"]') as HTMLButtonElement;

    expect(marketBtn?.disabled).toBe(true);
    expect(fairBtn?.disabled).toBe(true);
    expect(coverBtn?.disabled).toBe(true);
  });

  it("does not overwrite user-typed custom min/max", () => {
    const onMinPrice = vi.fn();
    const onMaxPrice = vi.fn();

    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "custom",
        onSelect: vi.fn(),
        minPrice: "0.98",
        maxPrice: "1.02",
        onMinPrice,
        onMaxPrice,
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        capitalUsd: null,
        showCustom: true,
        sameAssetContext: SPCX_CONTEXT,
      }) as ReactNode }));
    });

    const button = container.querySelector('[data-testid="same-asset-strategy-market-centered"]') as HTMLButtonElement;
    expect(button?.disabled).toBe(true);

    // A custom width is the user's typed band: the strategy must not replace it, including on mount.
    expect(onMinPrice).not.toHaveBeenCalled();
    expect(onMaxPrice).not.toHaveBeenCalled();
  });

  it("applies the default strategy on mount (cover-both at 5.4 bps)", () => {
    const onMinPrice = vi.fn();
    const onMaxPrice = vi.fn();
    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "tight",
        onSelect: vi.fn(),
        minPrice: "",
        maxPrice: "",
        onMinPrice,
        onMaxPrice,
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        capitalUsd: null,
        showCustom: false,
        sameAssetContext: SPCX_CONTEXT,
      }) as ReactNode }));
    });
    const cover = container.querySelector('[data-testid="same-asset-strategy-cover-both"]') as HTMLButtonElement;
    expect(cover.className).toContain("bg-lemon");
    const minPrice = Number(onMinPrice.mock.calls[0]?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls[0]?.[0]);
    expect(minPrice).toBeLessThan(1);
    expect(maxPrice).toBeGreaterThan(1.00054);
  });

  it("applies a range when the selected width is micro", () => {
    const onMinPrice = vi.fn();
    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "micro",
        onSelect: vi.fn(),
        minPrice: "",
        maxPrice: "",
        onMinPrice,
        onMaxPrice: vi.fn(),
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        capitalUsd: null,
        showCustom: false,
        sameAssetContext: SPCX_CONTEXT,
      }) as ReactNode }));
    });
    expect(onMinPrice).toHaveBeenCalled();
    expect(Number(onMinPrice.mock.calls.at(-1)?.[0])).toBeGreaterThan(0);
    const button = container.querySelector('[data-testid="same-asset-strategy-market-centered"]') as HTMLButtonElement;
    act(() => { button.click(); });
    expect(Number(onMinPrice.mock.calls.at(-1)?.[0])).toBeGreaterThan(0.99);
  });

  it("updates the highlighted default when the premium arrives after the first render", () => {
    const renderAt = (premiumBps: number | null) => {
      const context = premiumBps === null ? null : { ...SPCX_CONTEXT, premiumBps };
      act(() => {
        root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
          presets: OPEN_RANGE_UI_PRESETS,
          selected: "tight",
          onSelect: vi.fn(),
          minPrice: "",
          maxPrice: "",
          onMinPrice: vi.fn(),
          onMaxPrice: vi.fn(),
          apr: { status: "ready", data: payloadFixture() },
          quotedRange: null,
          capitalUsd: null,
          showCustom: false,
          sameAssetContext: context,
        }) as ReactNode }));
      });
    };
    renderAt(null);
    expect(container.querySelector('[data-testid="same-asset-strategy-cover-both"]')).toBeNull();
    renderAt(3);
    const market = container.querySelector('[data-testid="same-asset-strategy-market-centered"]') as HTMLButtonElement;
    expect(market.className).toContain("bg-lemon");
    renderAt(12);
    const cover = container.querySelector('[data-testid="same-asset-strategy-cover-both"]') as HTMLButtonElement;
    expect(cover.className).toContain("bg-lemon");
  });

  it("switches the highlight to historical average when hourly closes arrive, until a click", () => {
    const now = Math.floor(Date.now() / 1000);
    const closes: HourlyClose[] = Array.from({ length: 80 }, (_, index) => ({ time: now - (index + 1) * 3_600, close: 1 }));
    function Probe({ history }: { history: readonly HourlyClose[] | null }) {
      const strategy = useSameAssetStrategy(SPCX_CONTEXT, "standard", () => {}, () => {}, undefined, history);
      return createElement("div", { "data-testid": "probe", "data-strategy": strategy.sameAssetStrategy });
    }
    const strategyOf = () => container.querySelector("[data-testid=probe]")!.getAttribute("data-strategy");
    act(() => { root.render(createElement(Probe, { history: null })); });
    expect(strategyOf()).toBe("cover-both");
    act(() => { root.render(createElement(Probe, { history: closes })); });
    expect(strategyOf()).toBe("historical-average");
  });

  it("treats a stale hourly series as missing and keeps the premium default", () => {
    const closes: HourlyClose[] = Array.from({ length: 80 }, (_, index) => ({ time: 1_700_000_000 - (index + 1) * 3_600, close: 1 }));
    function Probe() {
      const strategy = useSameAssetStrategy(SPCX_CONTEXT, "standard", () => {}, () => {}, undefined, closes);
      return createElement("div", { "data-testid": "probe", "data-strategy": strategy.sameAssetStrategy });
    }
    act(() => { root.render(createElement(Probe)); });
    expect(container.querySelector("[data-testid=probe]")!.getAttribute("data-strategy")).toBe("cover-both");
  });

  it("shows the historical band, hides a disabled coverage row, notes identical bands, and warns when the market is outside", () => {
    const bands = {
      tight: { priceLower: 0.99, priceUpper: 1.0001, tickLower: -10, tickUpper: 10 },
      standard: { priceLower: 0.99, priceUpper: 1.0001, tickLower: -10, tickUpper: 10 },
      wide: { priceLower: 0.95, priceUpper: 1.05, tickLower: -50, tickUpper: 50 },
      micro: { priceLower: 0.98, priceUpper: 1.02, tickLower: -20, tickUpper: 20 },
    };
    act(() => {
      root.render(createElement(LocaleProvider, { locale: "en", children: createElement(RangePresetPicker, {
        presets: OPEN_RANGE_UI_PRESETS,
        selected: "tight",
        onSelect: vi.fn(),
        minPrice: "",
        maxPrice: "",
        onMinPrice: vi.fn(),
        onMaxPrice: vi.fn(),
        apr: { status: "ready", data: payloadFixture() },
        quotedRange: null,
        sameAssetContext: SPCX_CONTEXT,
        sameAssetStrategy: "historical-average",
        applyStrategy: vi.fn(),
        historyWindow: "7d",
        onHistoryWindow: vi.fn(),
        windowReady: { "7d": true, "30d": true },
        coverageByWidth: { tight: 0.5, standard: 0.8, wide: 0.95, micro: 0.4 },
        displayBands: bands,
        unavailable: { wide: "At most 70 bins" },
        showBinCap: true,
      }) as ReactNode }));
    });
    expect(container.querySelector("[data-testid='preset-tight']")!.textContent).toContain("0.9900–1.0001");
    expect(container.querySelector("[data-testid='preset-tight']")!.textContent).not.toContain("±");
    expect(container.querySelector("[data-testid='historical-coverage-wide']")).toBeNull();
    expect(container.querySelector("[data-testid='historical-coverage-tight']")!.textContent).toContain("In range 50% of the past 7 days");
    expect(container.querySelector("[data-testid='historical-same-band']")!.textContent).toMatch(/Tight, Standard/);
    expect(container.querySelector("[data-testid='historical-outside']")!.textContent).toBe("The market price is outside this band.");
    expect(container.querySelector("[data-testid='same-asset-strategy-historical-average']")!.textContent).toContain("Historical average");
    expect(container.querySelector("[data-testid='bin-cap-note']")!.textContent).toContain("70 bins");
  });
});

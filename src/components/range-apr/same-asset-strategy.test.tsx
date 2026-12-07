// @vitest-environment happy-dom
/* eslint-disable react/no-children-prop */

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/locale-context";
import { RangePresetPicker } from "./range-preset-picker";
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import type { SameAssetPairContext } from "@/lib/range-apr/same-asset-presets";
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

    const minPrice = Number(onMinPrice.mock.calls[0]?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls[0]?.[0]);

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

    const minPrice = Number(onMinPrice.mock.calls[0]?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls[0]?.[0]);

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

    const minPrice = Number(onMinPrice.mock.calls[0]?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls[0]?.[0]);

    // Cover-both: spans 1.0000 to 1.00054 plus ±5 bps buffer
    expect(minPrice).toBeLessThan(1.0);
    expect(maxPrice).toBeGreaterThan(1.00054);
    expect(maxPrice - minPrice).toBeGreaterThan(0.001); // Wider than tight
  });

  it("market-centered strategy respects Meteora bin spacing", () => {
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

    const minPrice = Number(onMinPrice.mock.calls[0]?.[0]);
    const maxPrice = Number(onMaxPrice.mock.calls[0]?.[0]);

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

    // onMinPrice/onMaxPrice should not have been called (button is disabled)
    expect(onMinPrice).not.toHaveBeenCalled();
    expect(onMaxPrice).not.toHaveBeenCalled();
  });
});

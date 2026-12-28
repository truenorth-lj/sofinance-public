import { describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { NATIVE_ETH, USDC as BASE_USDC } from "@sofinance/engine/protocols/base-cl";
import {
  appendPoolPreviewParams,
  parsePoolPreviewParams,
  parsePreviewAmountParam,
  parsePreviewPresetParam,
  previewAmountForMint,
} from "./pool-preview-params";

describe("pool preview URL params", () => {
  it("parses a positive amount and a known preset, including arrays and mixed case", () => {
    expect(parsePoolPreviewParams({ amount: "100", preset: "tight" })).toEqual({ amount: "100", preset: "tight" });
    expect(parsePoolPreviewParams({ amount: ["50.5"], preset: ["TIGHT"] })).toEqual({ amount: "50.5", preset: "tight" });
    expect(parsePreviewPresetParam("Micro")).toBe("micro");
    expect(parsePreviewPresetParam("STANDARD")).toBe("standard");
    expect(parsePreviewPresetParam("wide")).toBe("wide");
  });

  it("ignores unknown presets and invalid amounts", () => {
    expect(parsePreviewPresetParam("custom")).toBeNull();
    expect(parsePreviewPresetParam("best")).toBeNull();
    expect(parsePreviewPresetParam("")).toBeNull();
    for (const amount of ["", "0", "-1", "NaN", "Infinity", "-Infinity", "1e2", "abc", "100usd", " ", "+10"]) {
      expect(parsePreviewAmountParam(amount), amount).toBeNull();
    }
    expect(parsePoolPreviewParams({ amount: "nope", preset: "nope" })).toEqual({ amount: null, preset: null });
  });

  it("prefills a deep-linked amount only for USD stablecoins", () => {
    expect(previewAmountForMint(USDC_MINT, "50")).toBe("50");
    expect(previewAmountForMint(USDT_MINT, "25")).toBe("25");
    expect(previewAmountForMint(BASE_USDC, "10")).toBe("10");
    expect(previewAmountForMint(USDC_MINT, null)).toBe("100");
    expect(previewAmountForMint(NATIVE_SOL_MINT, "100")).toBe("");
    expect(previewAmountForMint(NATIVE_ETH, "100")).toBe("");
    expect(previewAmountForMint(null, "100")).toBe("");
  });

  it("appends valid preview params without dropping an existing query", () => {
    expect(appendPoolPreviewParams("/pools/spcx-spcxx-raydium-1bps", { amount: "100", preset: "tight" }))
      .toBe("/pools/spcx-spcxx-raydium-1bps?amount=100&preset=tight");
    expect(appendPoolPreviewParams("/pools?openPool=abc", { amount: "100", preset: "tight" }))
      .toBe("/pools?openPool=abc&amount=100&preset=tight");
    expect(appendPoolPreviewParams("/pools?openPool=abc", { amount: null, preset: null })).toBe("/pools?openPool=abc");
  });
});

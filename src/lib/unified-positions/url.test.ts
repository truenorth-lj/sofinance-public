import { describe, expect, it } from "vitest";
import { initialSelectionFromQuery } from "./url";

describe("initialSelectionFromQuery (/app URL state)", () => {
  it("?position= passes any valid key through unchanged (no source is special-cased here)", () => {
    expect(initialSelectionFromQuery({ position: "raydium-clmm:Mint111", view: "withdraw" }))
      .toEqual({ initialView: "portfolio", initialMint: "", initialPositionKey: "raydium-clmm:Mint111", initialCompoundAll: false, initialAdd: false });
  });
  it("?position= picks a Robinhood Chain or Meteora position by key", () => {
    expect(initialSelectionFromQuery({ position: "meteora-dlmm:Pos111" }).initialPositionKey).toBe("meteora-dlmm:Pos111");
    expect(initialSelectionFromQuery({ position: "uniswap-v4-rhc:4077059", view: "withdraw" }))
      .toEqual({ initialView: "portfolio", initialMint: "", initialPositionKey: "uniswap-v4-rhc:4077059", initialCompoundAll: false, initialAdd: false });
  });
  it("old ?mint= and ?positionMint= links still work (back-compat)", () => {
    expect(initialSelectionFromQuery({ mint: "OldMint", view: "performance" })).toEqual({ initialView: "performance", initialMint: "OldMint", initialPositionKey: "", initialCompoundAll: false, initialAdd: false });
    expect(initialSelectionFromQuery({ positionMint: "OldMint2" }).initialMint).toBe("OldMint2");
    expect(initialSelectionFromQuery({ mint: ["A", "B"] }).initialMint).toBe("A");
  });
  it("a valid ?position= wins over ?mint=; an invalid one falls back to it", () => {
    expect(initialSelectionFromQuery({ position: "uniswap-v4-rhc:1", mint: "M" }).initialMint).toBe("");
    expect(initialSelectionFromQuery({ position: "rhc-uniswap-v4:1", mint: "M" })).toEqual({ initialView: "portfolio", initialMint: "M", initialPositionKey: "", initialCompoundAll: false, initialAdd: false });
    expect(initialSelectionFromQuery({ position: "nope:1", mint: "M" })).toEqual({ initialView: "portfolio", initialMint: "M", initialPositionKey: "", initialCompoundAll: false, initialAdd: false });
  });
  it("old operation views (compound, deposit, add, withdraw) and unknown ones land on Portfolio; performance stays", () => {
    for (const view of ["rhc", "compound", "deposit", "add", "withdraw"]) expect(initialSelectionFromQuery({ view }).initialView).toBe("portfolio");
    expect(initialSelectionFromQuery({}).initialView).toBe("portfolio");
    expect(initialSelectionFromQuery({ view: "performance" }).initialView).toBe("performance");
  });
  it("?compoundAll=1 and ?add=1 open the existing Compound all and Add liquidity flows", () => {
    expect(initialSelectionFromQuery({ compoundAll: "1" })).toMatchObject({ initialCompoundAll: true, initialAdd: false });
    expect(initialSelectionFromQuery({ position: "raydium-clmm:Mint111", add: "1" }))
      .toMatchObject({ initialPositionKey: "raydium-clmm:Mint111", initialAdd: true, initialCompoundAll: false });
    expect(initialSelectionFromQuery({ compoundAll: "true", add: "yes" })).toMatchObject({ initialCompoundAll: false, initialAdd: false });
  });
});

import { describe, expect, it } from "vitest";
import { rangeAprPayload } from "./display-policy";
import { estimateForSelection } from "./selection";
import { MAX_POOL_AVERAGE_APR_MULTIPLE } from "./estimate-policy";
import { aprPctBefore, orcaLivePayload, type OrcaLivePool } from "./orca-live-range-apr.fixture";
import { poolAverageLpAprPct } from "./pool-average-apr";
import { toRangeAprInputs } from "./selection";
import type { PoolRangeAprPayload, RangeAprPresetId } from "./types";

const IDS: RangeAprPresetId[] = ["micro", "tight", "standard", "wide"];
const THIN = { status: "unavailable", reason: "thin-liquidity" };

function aprOf(payload: PoolRangeAprPayload, id: RangeAprPresetId): number | string {
  const estimate = payload.presets.find((preset) => preset.id === id)!.estimate;
  return estimate.status === "ok" ? estimate.aprPct : estimate.reason;
}

describe("live Orca pools, 2026-12-07 capture ($100 basis)", () => {
  it("Hp53 SOL/JitoSOL: the Standard and Wide ~2,000% / ~670% readings are withheld, Micro and Tight stay", () => {
    const payload = orcaLivePayload("hp53");
    const before = aprPctBefore("hp53");
    expect(before.standard).toBeGreaterThan(1900);
    expect(before.wide).toBeGreaterThan(600);
    expect(aprOf(payload, "standard")).toBe("thin-liquidity");
    expect(aprOf(payload, "wide")).toBe("thin-liquidity");
    expect(aprOf(payload, "micro")).toBeCloseTo(before.micro, 1);
    expect(aprOf(payload, "tight")).toBeCloseTo(before.tight, 1);
    expect(payload.presets.find((preset) => preset.id === "standard")!.estimate).toEqual(THIN);
  });

  it("SOL/JupSOL: the ~250% Standard reading and the Wide one are withheld, Micro and Tight stay", () => {
    const payload = orcaLivePayload("jupsol");
    const before = aprPctBefore("jupsol");
    expect(before.standard).toBeGreaterThan(240);
    expect(aprOf(payload, "standard")).toBe("thin-liquidity");
    expect(aprOf(payload, "wide")).toBe("thin-liquidity");
    expect(aprOf(payload, "micro")).toBeCloseTo(before.micro, 1);
    expect(aprOf(payload, "tight")).toBeCloseTo(before.tight, 1);
  });

  it.each(["cbbtc1", "cbbtc5"] as const)("%s: every preset reads as it did before", (key: OrcaLivePool) => {
    const payload = orcaLivePayload(key);
    const before = aprPctBefore(key);
    for (const id of IDS) expect(aprOf(payload, id)).toBeCloseTo(before[id], 1);
  });

  it("cbBTC/WBTC 1 bp reads 31.6 / 33.1 / 35.7 / 47.4%", () => {
    const payload = orcaLivePayload("cbbtc1");
    expect(IDS.map((id) => Number((aprOf(payload, id) as number).toFixed(1)))).toEqual([31.6, 33.1, 35.7, 47.4]);
  });

  it("cbBTC/WBTC 5 bp reads 27.7 / 26.6 / 29.0 / 54.5%", () => {
    const payload = orcaLivePayload("cbbtc5");
    expect(IDS.map((id) => Number((aprOf(payload, id) as number).toFixed(1)))).toEqual([27.7, 26.6, 29.0, 54.5]);
  });

  it.each(["hp53", "jupsol", "cbbtc1", "cbbtc5"] as const)("%s: nothing displayed exceeds the pool-average multiple, at the card's $1,000 basis too", (key) => {
    const payload = orcaLivePayload(key);
    const average = poolAverageLpAprPct({ ...toRangeAprInputs(payload) })!;
    for (const capital of [undefined, 100, 1000, 25_000]) {
      for (const preset of rangeAprPayload(payload, capital).presets) {
        if (preset.estimate.status === "ok") expect(preset.estimate.aprPct).toBeLessThanOrEqual(average * MAX_POOL_AVERAGE_APR_MULTIPLE);
      }
    }
  });

  it("Hp53 shows its Micro/Tight numbers (a few percent) as the headline, not ~2,000%", () => {
    const shown = rangeAprPayload(orcaLivePayload("hp53"), 1000).presets.flatMap((preset) => (preset.estimate.status === "ok" ? [preset.estimate.aprPct] : []));
    expect(shown.length).toBeGreaterThan(0);
    expect(Math.max(...shown)).toBeLessThan(10);
  });

  it("Hp53: a custom range over the thin ticks and the Standard preset both resolve to the thin-liquidity reason", () => {
    const payload = rangeAprPayload(orcaLivePayload("hp53"), 1000);
    const standard = payload.presets.find((preset) => preset.id === "standard")!;
    expect(estimateForSelection(payload, { preset: "standard", minPrice: "", maxPrice: "" })).toMatchObject({ status: "ready", estimate: THIN });
    expect(standard.estimate).toEqual(THIN);
  });
});

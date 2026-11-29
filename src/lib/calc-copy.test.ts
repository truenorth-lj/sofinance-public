import { describe, expect, it } from "vitest";
import { meteoraDlmmDescriptor } from "@/lib/dex/meteora-dlmm/descriptor";
import { CALC_COPY } from "./calc-copy";
import { planDataNotice, PLAN_HIDDEN_RISK_LINE } from "./lp-plan-notice";
import { planPoolTerms } from "./lp-plan-pool-terms";
import { shareCalcPriceMoveNote } from "./pool-kind-copy";

const en = CALC_COPY.en;
const zh = CALC_COPY["zh-hans"];
const meteora = planPoolTerms({ descriptor: meteoraDlmmDescriptor, listOpenReason: null, symbols: ["TSLAx", "TSLA"] });
const legacy = planPoolTerms({ descriptor: null, listOpenReason: null });
const STOCK = { mintA: "a", mintB: "b" };
const ZH_BANNED = /赚|收益|被动收入|保本|年化收益|复利收益|零费用|免费|免手续费|海外|境外/;

/** The pre-C1 English footnote, verbatim from the dialog, as the byte-identical reference. */
const oldFootnote = (asset: string, terms: typeof meteora, exit: "usdc" | "tokens", capped: boolean, unknown: boolean) =>
  `Best case from the pool's past fees, the same fees every day (not compounded), counted in ${asset}: fees ${terms.lpShareLabel}, ${terms.openCost.rowLabel} to open, ${terms.exitCost[exit].label}.${capped ? " Fees are capped at what the pool actually paid, shared with your deposit." : unknown ? ` This pool's ${asset} price is unknown right now, so fees are not capped at what the pool paid and no dollar value is shown.` : ""} ${shareCalcPriceMoveNote(STOCK)} Network fees are ignored. Not a forecast.`;

describe("calculator copy", () => {
  it("keeps English byte-identical to the strings it replaced", () => {
    for (const terms of [meteora, legacy]) for (const exit of ["usdc", "tokens"] as const) for (const [capped, unknown] of [[true, false], [false, true], [false, false]] as const) {
      expect(en.footnote({ asset: "TSLA", terms, exit, capped, priceUnknown: unknown, pool: STOCK })).toBe(oldFootnote("TSLA", terms, exit, capped, unknown));
    }
    expect(en.hiddenRisk).toBe(PLAN_HIDDEN_RISK_LINE);
    expect(en.aprLabel({ windowDays: 7, sampleDays: 7 })).toBe("Est. fee APR · 7-day avg");
    expect(en.atLow({ windowDays: 30, sampleDays: 13 })).toBe("At the 13-day pool avg (all data so far)");
    expect(en.after("1Y", true)).toBe("After 1Y, HODL + more shares");
    expect(en.tiles.forPeriod("10 TSLA", 1)).toBe(" · 10 TSLA for 1 day");
    expect(en.tiles.breakEvenDay(null)).toBe("Not in this period");
    expect(en.chart.date(Date.UTC(2026, 10, 29))).toBe("Nov 29");
    const warn = planDataNotice({ sampleDays: 12, poolTvlUsd: 1238.25 })!;
    expect(en.notice(warn)).toBe(warn.message);
  });

  it("words zh cost lines from the same fee facts, with no banned words", () => {
    expect(meteora.facts).toMatchObject({ lpCut: { pct: expect.any(String) }, open: { kind: "swap" } });
    const lines = [meteora, legacy].flatMap((terms) => (["usdc", "tokens"] as const).flatMap((exit) => [true, false].map((capped) =>
      zh.footnote({ asset: "TSLA", terms, exit, capped, priceUnknown: !capped, pool: STOCK }))));
    for (const line of lines) {
      expect(line).not.toMatch(ZH_BANNED);
      expect(line).toContain("非价格预测");
      expect(line).not.toMatch(/Best case|Network fees|forecast/);
    }
    const fee = meteora.facts.open.kind === "swap" ? meteora.facts.open.feePct : null;
    if (fee) expect(lines[0]).toContain(`${fee}% 平台费`);
    expect(zh.hiddenRisk).toMatch(/^手续费不保证。/);
    expect(zh.chart.date(Date.UTC(2026, 10, 29))).toBe("11月29日");
    expect(zh.notice(planDataNotice({ sampleDays: 12, poolTvlUsd: 1238.25 })!)).toContain("约 $1,238");
    expect(zh.notice(planDataNotice({ sampleDays: 0, poolTvlUsd: 1e9 })!)).not.toMatch(/[a-z]{3,}/);
  });
});

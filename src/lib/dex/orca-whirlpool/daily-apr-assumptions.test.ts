import { describe, expect, it } from "vitest";
import { orcaDailyAprAssumptions } from "./daily-apr-assumptions";

describe("orcaDailyAprAssumptions", () => {
  it("says every day uses today's TVL when none is stored, and how many are stored when some are", () => {
    expect(orcaDailyAprAssumptions()).toMatch(/every day here is divided by today's TVL/);
    expect(orcaDailyAprAssumptions({ storedDays: 3, days: 10 })).toMatch(/3 of 10 days use that day's stored TVL/);
    expect(orcaDailyAprAssumptions({ storedDays: 0, days: 10, storeProblem: "x" })).toMatch(/\(x\)/);
    expect(orcaDailyAprAssumptions()).not.toMatch(/Raydium|Byreal|Meteora/);
  });
  it("tells an adaptive-fee pool's reader that the volatile-time surcharge is not counted", () => {
    expect(orcaDailyAprAssumptions({ storedDays: 0, days: 10, adaptiveFee: true })).toMatch(/adaptive fee: feeRate is its base fee/);
    expect(orcaDailyAprAssumptions()).not.toMatch(/adaptive/);
  });
});

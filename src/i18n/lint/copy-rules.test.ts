import { describe, expect, it } from "vitest";
import { chineseCopyViolations, englishCopyViolations } from "./copy-rules";

describe("copy rules", () => {
  it("rejects banned English words but allows 'Fees not guaranteed'", () => {
    for (const text of ["Earn more", "high yield", "APY 12%", "guaranteed fees", "an open source app", "built overseas", "backtested"]) {
      expect(englishCopyViolations(text), text).not.toEqual([]);
    }
    expect(englishCopyViolations("Fees not guaranteed. Collect trading fees.")).toEqual([]);
  });

  it("rejects banned Chinese words but allows 手续费不保证", () => {
    for (const text of ["稳赚", "收益率", "被动收入", "保本", "保证收益", "零费用", "免费开仓", "免手续费", "海外用户", "境外", "年化收益"]) {
      expect(chineseCopyViolations(text), text).not.toEqual([]);
    }
    expect(chineseCopyViolations("收取交易手续费。手续费不保证。零绩效费。")).toEqual([]);
    // English words count as whole words: a /learn link is fine, "earn" or "yields" is not.
    expect(chineseCopyViolations("请先阅读[如何开设 LP 仓位](/zh-hans/learn/how-to-open-an-lp-position)。")).toEqual([]);
    for (const text of ["可以earn手续费", "高 yields", "APY 10%", "backtest 结果"]) expect(chineseCopyViolations(text), text).not.toEqual([]);
  });

  it("rejects Traditional characters and Taiwan terms", () => {
    expect(chineseCopyViolations("這個")[0]?.rule).toBe("Traditional character");
    expect(chineseCopyViolations("网路")[0]?.rule).toBe("Taiwan term");
    expect(chineseCopyViolations("网络 信息 数据 账户")).toEqual([]);
  });

  it("rejects ICU number/date arguments in both languages (numbers stay en-US, passed pre-formatted)", () => {
    expect(englishCopyViolations("{amount, number} USD")).toEqual([{ rule: "locale-formatted ICU argument", match: "{amount, number" }]);
    expect(chineseCopyViolations("{when, date, short}")[0]?.rule).toBe("locale-formatted ICU argument");
    expect(chineseCopyViolations("{count, plural, other {# 个仓位}}")).toEqual([]);
  });

  it("rejects digits outside placeholders where numbers must come from data", () => {
    expect(chineseCopyViolations("协议费 0.10%", { noDigits: true })[0]?.rule).toBe("digit outside a placeholder");
    expect(chineseCopyViolations("协议费 {fee}", { noDigits: true })).toEqual([]);
    expect(chineseCopyViolations("协议费 0.10%")).toEqual([]);
  });
});

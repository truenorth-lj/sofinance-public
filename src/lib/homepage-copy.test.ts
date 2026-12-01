import { describe, expect, it } from "vitest";
import { chineseCopyViolations, englishCopyViolations } from "@/i18n/lint/copy-rules";
import { homepageCopy, formatUpdatedLabel, HOMEPAGE_COPY } from "@/lib/homepage-copy";
import { updatedLabel } from "@/lib/snapshot-updated";

function allStrings(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") into.push(value);
  else if (typeof value === "function") {
    try {
      const out = value.length === 0 ? value() : value("SPCX");
      if (typeof out === "string") into.push(out);
    } catch { /* skip window-shaped helpers */ }
  } else if (Array.isArray(value)) value.forEach((item) => allStrings(item, into));
  else if (value && typeof value === "object") Object.values(value).forEach((item) => allStrings(item, into));
  return into;
}

describe("homepageCopy", () => {
  it("keeps English hero, estimator, top-pools and stock strings bit-identical to the previous constants", () => {
    const en = homepageCopy("en");
    expect(en.hero.h1).toBe("Hold the stock. Collect the fees.");
    expect(en.hero.h1Lead + en.hero.h1Emphasis).toBe(en.hero.h1);
    expect(en.hero.subline).toBe(
      "Put two tokens of the same stock, like TSLAx and TSLA, in one pool. Traders swap between them, and you collect a share of the swap fees.",
    );
    expect(en.hero.seePools).toBe("See pools");
    expect(en.hero.howItWorks).toBe("How it works");
    expect(en.hero.trust.map((item) => item.text)).toEqual([
      "Self-custodial: we never hold your keys",
      "Zero performance fee",
      "Solana + Robinhood Chain",
    ]);
    expect(en.estimator.title).toBe("Estimated fees collected");
    expect(en.estimator.risk).toBe("Assumes price stays in range. Not a prediction. Fees not guaranteed.");
    expect(en.topPools.title).toBe("Top pools");
    expect(en.topPools.subtitle).toBe("Pools over $5k TVL, ranked by 7d estimated APR.");
    expect(en.topPools.seeAll(2)).toBe("See all 2 pools →");
    expect(en.topPools.seeAll(1)).toBe("See all 1 pool →");
    expect(en.stocks.gainersTitle).toBe("Top Gainers");
    expect(en.stocks.notice).toBe("Not available to US persons or restricted regions. Tokens are issued by third parties.");
  });

  it("omits the fee trust line and the JSON-LD offer description in zh-Hans only", () => {
    const zh = homepageCopy("zh-hans");
    expect(zh.hero.trust.map((item) => item.id)).toEqual(["custody", "chains"]);
    expect(zh.hero.trust.some((item) => item.id === "fee")).toBe(false);
    expect(zh.jsonLd.offerDescription).toBeNull();
    expect(homepageCopy("en").jsonLd.offerDescription).toBe("Zero performance fee. Self-custodial.");
    expect(zh.hero.h1Lead + zh.hero.h1Emphasis).toBe(zh.hero.h1);
  });

  it("passes the copy rules in both languages", () => {
    for (const text of allStrings(HOMEPAGE_COPY.en)) {
      expect(englishCopyViolations(text), text).toEqual([]);
    }
    const zh = homepageCopy("zh-hans");
    const texts = allStrings(zh);
    texts.push(zh.estimator.windowAvg({ windowDays: 7, sampleDays: 7 }));
    texts.push(zh.estimator.windowAvg({ windowDays: 30, sampleDays: 13, coversAllData: true }));
    texts.push(zh.estimator.windowAvg({ windowDays: 30, sampleDays: 29, coversAllData: false }));
    texts.push(zh.estimator.feeAprLabel("7 日平均"));
    texts.push(zh.topPools.seeAll(4));
    texts.push(zh.stocks.noticeSnapshot("2026-10-30 11:00 UTC"));
    texts.push(zh.stocks.buySr("Tesla"));
    for (const text of texts) {
      expect(chineseCopyViolations(text), text).toEqual([]);
      expect(text, text).not.toMatch(/[A-Za-z]{3,} [a-z]{3,} [a-z]{3,}/);
    }
  });

  it("formats the English updated label exactly as updatedLabel did", () => {
    const sources = [{ chain: "solana" as const, fetchedAt: "2026-10-30T11:02:00.000Z", stale: false }];
    expect(formatUpdatedLabel(sources, "en")).toBe(updatedLabel(sources));
    expect(formatUpdatedLabel(sources, "en")).toBe("Updated 2026-10-30 11:02 UTC");
    expect(formatUpdatedLabel(sources, "zh-hans")).toBe("更新于 2026-10-30 11:02 UTC");
    const delayed = [{ ...sources[0]!, stale: true }];
    expect(formatUpdatedLabel(delayed, "en")).toBe(updatedLabel(delayed));
    expect(formatUpdatedLabel(delayed, "zh-hans")).toContain("数据延迟");
  });
});

import type { Locale } from "@/i18n/config";
import { planAprLabel } from "@/components/plan/pool-plan-basis";
import { aprWindowAvgLabel } from "@/lib/lp-plan-best-apr";
import { PLAN_HIDDEN_RISK_LINE, type PlanDataNotice } from "@/lib/lp-plan-notice";
import type { ExitAsset } from "@/lib/lp-intent";
import { planCutCopy, type PlanPoolTerms, type PlanTermsFacts } from "@/lib/lp-plan-pool-terms";
import { isNeutralAssetCopyPool, shareCalcPriceMoveNote } from "@/lib/pool-kind-copy";
import { POOLS_COPY } from "@/lib/pools-copy";
import { CALCULATE_LABEL } from "@/lib/unified-pools/calculate-label";

/**
 * Copy of the pools-page "Calculate" dialog (`ShareCalcDialog`, `HodlVsPool`, `ProjectionChart`), per locale. English is
 * the existing wording, built from the same helpers, so English output is unchanged (the Plan page reuses the tiles and
 * the chart in English). zh words the cost lines from `PlanPoolTerms.facts`, the same numbers as the English labels.
 * Numbers stay en-US; amounts arrive already formatted.
 */
type AprWindow = { windowDays: number; sampleDays: number; coversAllData?: boolean };

export type CalcFootnote = {
  asset: string; terms: PlanPoolTerms; exit: ExitAsset;
  /** Fees capped at what the pool paid; else whether the price is unknown (so nothing is capped). */
  capped: boolean; priceUnknown: boolean;
  /** The pool's mints: pick the stock vs same-asset price-move clause. */
  pool: { mintA?: string | null; mintB?: string | null };
  /** The projection window: picks "net of" vs "after" DEX-cut copy (#574). Omitted = after / unknown. */
  window?: { feesNetOfProtocol?: boolean } | null;
};

export type CalcCopy = {
  close: string; closeCalculator: string; dialog: (pair: string) => string;
  youPutIn: string; amountIn: (asset: string) => string; enterAmount: (asset: string) => string; reading: string;
  /** Unavailable reason from the daily-APR read (English value), worded per locale. */
  dataReason: (english: string, noDays: boolean) => string;
  after: (range: string, shares: boolean) => string; plusMore: (symbol: string) => string;
  openPosition: string; openPositionIn: (pair: string) => string; disabledReason: (english: string) => string;
  aprLabel: (window: AprWindow) => string; feesCollected: string; protocolCut: (terms: PlanPoolTerms, window?: { feesNetOfProtocol?: boolean } | null) => string; openingCost: (asset: string) => string;
  closingCost: (exit: ExitAsset) => string; atLow: (window: AprWindow) => string;
  footnote: (input: CalcFootnote) => string; hiddenRisk: string; notice: (notice: NonNullable<PlanDataNotice>) => string;
  projected: string; horizon: string; differenceByHorizon: string; range: (days: number) => string;
  tiles: {
    heading: string; gain: (shares: boolean) => string;
    collect: (shareSymbol: string | null, holdLabel: string) => string; forPeriod: (amount: string, days: number) => string;
    hodl: string; hodlPlus: (shares: boolean) => string; vsHodl: (signed: string) => string; difference: string; breakEven: string;
    breakEvenDay: (day: number | null) => string; breakEvenSub: string;
  };
  chart: { hodl: string; aria: (days: number, from: string, to: string) => string; date: (ms: number) => string };
};

const enShortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const rangeEn = (days: number) => (days === 365 ? "1Y" : `${days}D`);

const EN: CalcCopy = {
  close: "Close", closeCalculator: "Close share calculator", dialog: (pair) => `${CALCULATE_LABEL} for ${pair}`,
  youPutIn: "You put in", amountIn: (asset) => `Amount in ${asset}`,
  enterAmount: (asset) => `Enter an amount in ${asset} to see the projection.`, reading: "Reading this pool's past fees…",
  dataReason: (english) => english,
  after: (range, shares) => `After ${range}, HODL + ${shares ? "more shares" : "fees"}`, plusMore: (symbol) => ` + more ${symbol}`,
  openPosition: "Open position", openPositionIn: (pair) => `Open position in ${pair}`, disabledReason: (english) => english,
  aprLabel: planAprLabel, feesCollected: "Fees collected", protocolCut: (terms, window) => planCutCopy(terms, window).cutRowLabel,
  openingCost: (asset) => `Opening cost (${asset} deposit)`,
  closingCost: (exit) => (exit === "usdc" ? "Closing cost (to USDC)" : "Closing cost (keep tokens)"),
  atLow: (window) => `At the ${aprWindowAvgLabel(window, "pool avg")}`,
  footnote: ({ asset, terms, exit, capped, priceUnknown, pool, window }) =>
    `Best case from the pool's past fees, the same fees every day (not compounded), counted in ${asset}: fees ${planCutCopy(terms, window).lpShareLabel}, ${terms.openCost.rowLabel} to open, ${terms.exitCost[exit].label}.${capped ? " Fees are capped at what the pool actually paid, shared with your deposit." : priceUnknown ? ` This pool's ${asset} price is unknown right now, so fees are not capped at what the pool paid and no dollar value is shown.` : ""} ${shareCalcPriceMoveNote(pool)} Network fees are ignored. Not a forecast.`,
  hiddenRisk: PLAN_HIDDEN_RISK_LINE,
  notice: (notice) => notice.message,
  projected: "Projected value", horizon: "Horizon", differenceByHorizon: "Difference vs HODL by horizon", range: rangeEn,
  tiles: {
    heading: "HODL vs. HODL", gain: (shares) => (shares ? "more shares" : "fees"),
    collect: (shareSymbol, holdLabel) => (shareSymbol ? `Collect more ${shareSymbol} while you hold ${shareSymbol}` : `Collect swap fees while you hold ${holdLabel}`),
    forPeriod: (amount, days) => ` · ${amount} for ${days} ${days === 1 ? "day" : "days"}`,
    hodl: "HODL", hodlPlus: (shares) => `HODL + ${shares ? "more shares" : "fees"}`, vsHodl: (signed) => `${signed} vs HODL`, difference: "Difference", breakEven: "Break-even",
    breakEvenDay: (day) => (day === null ? "Not in this period" : `Day ${day}`), breakEvenSub: "Fees cover opening and closing",
  },
  chart: {
    hodl: "HODL",
    aria: (days, from, to) => `Projected value over ${days} days, from ${from} to ${to}`,
    date: (ms) => enShortDate.format(new Date(ms)),
  },
};

const zhWindow = (window: AprWindow, avg: string) => {
  if (window.sampleDays >= window.windowDays) return `${window.windowDays} 天${avg}`;
  return `${window.sampleDays} 天${avg}（${window.coversAllData === false ? "跳过缺数据的日子" : "目前全部数据"}）`;
};

const zhCut = (cut: PlanTermsFacts["lpCut"], net?: boolean) => (cut ? (net ? `已扣除 ${cut.who} ${cut.pct}% 分成` : `扣除 ${cut.who} ${cut.pct}% 分成后`) : "无协议分成");
const zhOpen = (open: PlanTermsFacts["open"]) => open.kind === "legacy"
  ? `约 ${open.pct}%`
  : open.feePct === null ? `约 ${open.swapPct}% 兑换成本，不收平台费` : `约 ${open.swapPct}% 兑换成本加 ${open.feePct}% 平台费`;
const zhExit = (exit: ExitAsset, facts: PlanTermsFacts["exit"]) => {
  const fact = facts[exit];
  if (exit === "usdc") return `兑换回 USDC 约 ${fact.swapPct}%${fact.feePct === null ? "" : `，另加 ${fact.feePct}% 平台费`}`;
  if (fact.legacyNoSwap) return "领取池内代币无需兑换";
  return fact.feePct === null ? "领取池内代币不收平台费" : `领取池内代币收取 ${fact.feePct}% 平台费`;
};
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const rangeZh = (days: number) => (days === 365 ? "1 年" : `${days} 天`);

const ZH_HANS: CalcCopy = {
  close: "关闭", closeCalculator: "关闭计算器", dialog: (pair) => `计算 ${pair}`,
  youPutIn: "你投入", amountIn: (asset) => `${asset} 数量`,
  enterAmount: (asset) => `输入 ${asset} 数量以查看预估。`, reading: "正在读取该池过去的手续费…",
  dataReason: (_english, noDays) => (noDays ? "还没有同时具备交易量和 TVL 的完整 UTC 日，因此没有平均费率可显示。" : "暂时无法读取该池过去的手续费，请稍后再试。"),
  after: (range, shares) => `${range}后，HODL + ${shares ? "更多股份" : "手续费"}`, plusMore: (symbol) => ` + 更多 ${symbol}`,
  openPosition: "开仓", openPositionIn: (pair) => `在 ${pair} 开仓`, disabledReason: POOLS_COPY["zh-hans"].open.reason,
  aprLabel: (window) => `估算手续费 APR · ${zhWindow(window, "平均")}`, feesCollected: "收取的手续费", protocolCut: (_terms, window) => window?.feesNetOfProtocol === true ? "协议分成（已从手续费中扣除）" : "协议分成",
  openingCost: (asset) => `开仓成本（存入 ${asset}）`,
  closingCost: (exit) => (exit === "usdc" ? "平仓成本（换回 USDC）" : "平仓成本（保留代币）"),
  atLow: (window) => `按池子 ${zhWindow(window, "平均")}`,
  footnote: ({ asset, terms, exit, capped, priceUnknown, pool, window }) =>
    `按该池过去的手续费估算的最好情况，每天手续费相同（不复投），以 ${asset} 计：手续费${zhCut(terms.facts.lpCut, window?.feesNetOfProtocol === true)}，开仓${zhOpen(terms.facts.open)}，${zhExit(exit, terms.facts.exit)}。${capped ? "手续费以该池实际支付的为上限，并与你的存入资金分摊。" : priceUnknown ? `该池 ${asset} 的价格目前未知，因此手续费不以该池实际支付的为上限，也不显示美元价值。` : ""}${isNeutralAssetCopyPool(pool) ? "两种代币追踪同一资产，这部分价格变动不计入。" : "股票本身的价格变动对两边影响相同，不计入。"}未计网络费。不是预测。`,
  hiddenRisk: "手续费不保证。流动性池支付的手续费可能比以前少，甚至为零。",
  notice: (notice) => {
    const short = notice.shortDays !== undefined ? `${POOLS_COPY["zh-hans"].apr.basedOnDays(notice.shortDays)}。` : "";
    if (notice.kind === "hide") return "还没有完整一天的交易数据，因此不显示数字。";
    if (notice.kind === "warn" && notice.smallPoolUsd !== undefined) {
      return `${short}小型流动性池：池内约 ${usd.format(notice.smallPoolUsd)}。这些数字以该池实际支付的手续费为上限，并与你的存入资金分摊。池内资金这么少，几笔交易就可能让数字大幅波动。`;
    }
    return short || notice.message;
  },
  projected: "预估价值", horizon: "期限", differenceByHorizon: "各期限与 HODL 的差额", range: rangeZh,
  tiles: {
    heading: "HODL 对比 HODL", gain: (shares) => (shares ? "更多股份" : "手续费"),
    collect: (shareSymbol, holdLabel) => (shareSymbol ? `持有 ${shareSymbol} 的同时收取更多 ${shareSymbol}` : `持有 ${holdLabel} 的同时收取兑换手续费`),
    forPeriod: (amount, days) => ` · ${amount}，${days} 天`,
    hodl: "HODL", hodlPlus: (shares) => `HODL + ${shares ? "更多股份" : "手续费"}`, vsHodl: (signed) => `比 HODL ${signed}`, difference: "差额", breakEven: "回本",
    breakEvenDay: (day) => (day === null ? "本期内不回本" : `第 ${day} 天`), breakEvenSub: "手续费覆盖开仓和平仓成本",
  },
  chart: {
    hodl: "HODL",
    aria: (days, from, to) => `${days} 天的预估价值，从 ${from} 到 ${to}`,
    date: (ms) => { const date = new Date(ms); return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日`; },
  },
};

export const EN_CALC_TILES = EN.tiles;
export const EN_CALC_CHART = EN.chart;

export const CALC_COPY: Readonly<Record<Locale, CalcCopy>> = { en: EN, "zh-hans": ZH_HANS };

import { describe, expect, it } from "vitest";
import { NETWORK_FEE_COPY, NO_RANGE_FITS_COPY, SOL_REFUSED_COPY } from "@/components/unified-pools/registry-open/registry-open-model";
import { feeLine } from "@/components/unified-positions/registry-tools";
import { DEPOSIT_MINIMUM_UNAVAILABLE, OPEN_RANGES_UNAVAILABLE, SOL_NEED_UNKNOWN_COPY } from "@/lib/dex/client";
import { OPEN_COPY } from "./open-copy";

const en = OPEN_COPY.en;
const zh = OPEN_COPY["zh-hans"];
const ZH_BANNED = /赚|收益|被动收入|保本|年化收益|复利收益|零费用|免费|免手续费|海外|境外/;

/** Every string a zh copy table holds (functions sampled with fixed arguments). */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") return [];
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

describe("open dialog copy", () => {
  it("keeps English identical to the constants and helpers it replaced", () => {
    expect(en.modal.networkFee).toBe(NETWORK_FEE_COPY);
    expect(en.modal.solRefused).toBe(SOL_REFUSED_COPY);
    expect(en.modal.noRangeFits).toBe(NO_RANGE_FITS_COPY);
    for (const rule of [{ kind: "none" }, { kind: "swap-input-bps", bps: 10 }, { kind: "swap-output-bps", bps: 10 }, { kind: "harvest-bps", bps: 10 }] as const) {
      expect(en.modal.feeLine(rule, "into the pool tokens")).toBe(feeLine(rule as never, "into the pool tokens"));
    }
    expect(en.form.notSupportedYet).toBe("Not supported yet");
    expect(zh.form.notSupportedYet).toBe("暂不支持");
    expect(zh.reason("No eligible SOL, USDC, USDT, or pool token in this wallet")).toBe("此钱包中没有可用的 SOL、USDC、USDT 或池内代币");
    expect(zh.reason("Open-position input must be SOL, USDC, USDT, or a token in this pool")).toBe("开仓存入资产必须是 SOL、USDC、USDT，或此流动性池中的一种代币");
    expect(zh.reason("This token can't be used for this Byreal position. Use SOL, USDC, USDT or one of the pool's two tokens.")).toBe("不能用此代币存入这个 Byreal 仓位。请使用 SOL、USDC、USDT 或该池的两种代币之一。");
    expect(zh.reason("Use one of the pool's tokens, SOL, USDC or USDT for this deposit.")).toBe("请使用该池的代币、SOL、USDC 或 USDT 进行这笔存入。");
    expect(en.reason("anything")).toBe("anything");
    expect(en.reason("Not enough USDC (you have 5, entered 100)")).toContain("Lower the amount or add more of that token.");
    expect(en.reason("Protocol fee account for this input token is not set up, so it is unavailable as input right now. No transaction was built; please use another token.")).toContain("Try USDC, USDT, SOL, or the pool's other token.");
    expect(zh.reason("Not enough USDC (you have 5, entered 100)")).toContain("请降低数量或添加更多该代币。");
    expect(en.modal.status("inside")).toBe("Status: In range");
    expect(en.rhc.swap("1", "A", "2", "B", "1.9", 50, 0)).toBe("Swap 1 A → ≈2 B (min 1.9, slippage 50 bps)");
  });

  it("words the fee line from the same rule (swapped-part only), and maps server reasons at the UI edge", () => {
    expect(zh.modal.feeLine({ kind: "swap-input-bps", bps: 10 }, "into the pool tokens")).toBe("仅对我们兑换成池内代币的部分收取 0.1% 平台费，其余部分不收费。");
    expect(zh.modal.feeLine({ kind: "none" }, "")).toBe("不收平台费。");
    for (const english of [OPEN_RANGES_UNAVAILABLE, DEPOSIT_MINIMUM_UNAVAILABLE, SOL_NEED_UNKNOWN_COPY,
      "This range spans 200 bins, but one Meteora position holds at most 70, so it's not available to open yet. Pick a narrower range.",
      "This pool's token AbCd…wxyz charges a transfer fee and has transfers paused by its issuer, so SoFinance can't move it safely. Nothing was built.",
      "This amount is too small to add to every price step in this range. Try at least 0.12 TSLA.",
      "This pool's price ranges could not be worked out, so it can't be opened right now: We couldn't load this pool right now. Try again in a few minutes."]) {
      const worded = zh.reason(english);
      expect(worded, english).not.toBe(english);
      expect(worded, english).not.toMatch(/\b(the|this|and|can't|pool)\b/i);
    }
    expect(zh.reason("Some unknown upstream error")).toBe("Some unknown upstream error");
    expect(zh.modal.rent("Opening sets aside about 0.0071 SOL as position rent. You get it back when you fully withdraw.")).toBe("开仓会预留约 0.0071 SOL 作为仓位账户租金。全部提取时退还给你。");
    expect(zh.modal.rent("Opening sets aside about 0.0066 SOL as position rent. You get it back when you fully withdraw. Tick-array storage added for your range is shared with the pool and is not returned.")).toBe("开仓会预留约 0.0066 SOL 作为仓位账户租金。全部提取时退还给你。为你的区间增加的 tick 数组存储与流动性池共享，不会退还。");
  });

  it("words the native SOL deposit messages (Meteora / Orca SOL input) in zh, deposit share included", () => {
    expect(en.modal.addSolShortfall("2")).toBe("Not enough SOL: this add needs the 0.01 SOL reserve plus fees, and your wallet has 2 SOL.");
    expect(zh.modal.addSolShortfall("2")).toBe("SOL 不足：本次追加需预留 0.01 SOL 以及手续费，你的钱包有 2 SOL。");
    expect(zh.reason("Not enough SOL: this deposit uses 0.5000 SOL plus about 0.0200 SOL for network fees, token accounts and the reserve, and your wallet has 0.5100 SOL. Lower the amount or add about 0.0100 SOL."))
      .toBe("SOL 不足：这笔存入使用 0.5000 SOL，另需约 0.0200 SOL 支付网络费、代币账户和预留，你的钱包有 0.5100 SOL。请降低数量或再添加约 0.0100 SOL。");
    const open = (deposit: string) => `Not enough SOL: this open needs about 0.5600 SOL (${deposit}position rent 0.0570 SOL, refunded when you fully withdraw, plus 0.0021 SOL for new token accounts, 0.0042 SOL for temporary swap accounts, network fees and a 0.0100 SOL reserve), and your wallet has 0.3000 SOL. Add about 0.2600 SOL to open. Your wallet may also add a priority fee to each step, which must fit in your SOL.`;
    expect(zh.reason(open("the 0.5000 SOL you deposit, "))).toMatch(/^SOL 不足：本次开仓约需 0\.5600 SOL（存入的 0\.5000 SOL、仓位账户租金 0\.0570 SOL/);
    expect(zh.reason(open(""))).toMatch(/^SOL 不足：本次开仓约需 0\.5600 SOL（仓位账户租金 0\.0570 SOL/);
    expect(zh.reason("This token can't be used to open this Meteora position. Use SOL, USDC, USDT or one of the pool's two tokens.")).toBe("不能用此代币开这个 Meteora 仓位。请使用 SOL、USDC、USDT 或该池的两种代币之一。");
    expect(zh.reason("This token can't be used for this Orca position. Use SOL, USDC, USDT or one of the pool's two tokens.")).toBe("此代币不能用于这个 Orca 仓位。请使用 SOL、USDC、USDT 或该池的两种代币之一。");
  });

  it("has no banned words in any zh string", () => {
    const sampled = [
      ...strings(zh),
      zh.picker.inRange("80", true, "$1,000"), zh.picker.bestExplainer("Tight", "$1,000"), zh.modal.solShort("0.05", "0.04", "0.01"), zh.modal.addSolShortfall("2"),
      zh.modal.rent("Opening sets aside about 0.0066 SOL as position rent. You get it back when you fully withdraw."),
      zh.modal.rent("Opening sets aside about 0.0066 SOL as position rent. You get it back when you fully withdraw. Tick-array storage added for your range is shared with the pool and is not returned."),
      zh.rhc.fee("1", "B"), zh.rhc.noSwap("A"), zh.modal.feeLine({ kind: "swap-output-bps", bps: 10 }, ""),
      zh.reason("This token can't be used for this Byreal position. Use SOL, USDC, USDT or one of the pool's two tokens."),
      zh.reason("Use one of the pool's tokens, SOL, USDC or USDT for this deposit."),
    ];
    for (const text of sampled) expect(text).not.toMatch(ZH_BANNED);
  });
});

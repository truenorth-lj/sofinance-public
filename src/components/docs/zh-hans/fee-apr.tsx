import Link from "next/link";
import { localizedHref } from "@/i18n/links";
import { DOCS_ROUTES } from "@/lib/public-urls";

const zh = (path: string) => localizedHref(path, "zh-hans");

/** `/zh-hans/docs/fee-apr`: 1:1 translation of `app/[locale]/docs/fee-apr/page.tsx`. */
export function ZhHansDocsFeeApr() {
  return (
    <>
      <h2>交易手续费从哪里来？</h2>
      <p>
        SoFinance 帮助你在自己选择的价格区间内为 Raydium 池子提供流动性，尤其是同一资产的 xStock 类配对（封装版与未封装版）。当交易者兑换这个配对时，池子会收取
        <strong className="font-medium text-cream">交易手续费</strong>。仓位处于区间内时，会收取其中的一部分手续费。
      </p>
      <p>
        这不是 SoFinance 发放的质押奖励，也不是网站支付的利息。如果市场价格移出你选择的区间，在价格回到区间（或你重新设置区间）之前，你的仓位不会收取交易手续费。参见
        <Link href={zh(DOCS_ROUTES.risks)}>风险说明</Link>。
      </p>

      <h2>手续费 APR 如何计算</h2>
      <p>应用会显示几个相关的估算。它们都不是对你回报的预测。</p>
      <ul>
        <li>
          池子卡片上的<strong className="font-medium text-cream">区间 APR · 7d</strong>：根据近期交易量和手续费估算，假设在最佳候选区间（Micro / Tight / Standard / Wide）存入 $1,000。不是预测。
        </li>
        <li>
          Solana 开仓流程中的<strong className="font-medium text-cream">估算手续费 APR</strong> 基于过去 7 天的手续费数据挑选：它使用最近 7 个完整日的交易量，以及当前每个价格附近的流动性。它假设近期的交易量和价格走势会持续，只计算价格处于区间内时的手续费，并且不考虑无常损失和你的交易成本。
        </li>
      </ul>
      <p>
        流动性池列表为每个池子显示一个 APR：7 天估算。单日数据波动太大，不适合用来比较池子，因此不显示。
      </p>

      <h2>手续费 APR 不意味着什么</h2>
      <ul>
        <li>它是基于近期数据的估算，不是承诺。</li>
        <li>更窄的区间通常显示更高的估算 APR，也更早离开区间。</li>
        <li>在同一区间内，存入金额较大时，手续费的收取比率通常低于开仓估算所依据的约 $100 参考金额对应的比率。</li>
        <li>你的实际结果还取决于价格路径、兑换和费用，参见
          <Link href={zh(DOCS_ROUTES.fees)}>手续费（英文）</Link>。</li>
      </ul>
    </>
  );
}

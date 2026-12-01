import Link from "next/link";
import { localizedHref } from "@/i18n/links";
import { APP_ROUTES, DOCS_ROUTES } from "@/lib/public-urls";
import { EXTERNAL_LINK_PROPS } from "@/lib/social-links";
import { DOCS_EXAMPLE_TX } from "@/lib/docs-nav";

const zh = (path: string) => localizedHref(path, "zh-hans");

/** `/zh-hans/docs`: 1:1 translation of `app/[locale]/docs/page.tsx`. */
export function ZhHansDocsGettingStarted() {
  return (
    <>
      <h2>谁持有你的资金？</h2>
      <p>
        你自己。SoFinance 从不托管你的代币或私钥。你的资金始终在
        <strong className="font-medium text-cream">你自己的 Solana 钱包</strong>中。每一个链上操作，包括开仓、复投和提取，都是一笔未签名的交易，只有在你用该钱包
        <strong className="font-medium text-cream">签名</strong>后才会生效。
      </p>
      <p>
        Raydium 流动性仓位以一个标准的仓位 NFT 表示，它会进入你的钱包。SoFinance 构建并模拟交易；你的钱包批准交易。完整模型参见
        <Link href={zh(DOCS_ROUTES.security)}>安全与非托管</Link>。
      </p>

      <h2>如何验证交易</h2>
      <p>
        你签名且网络确认后，每一笔转账都在 Solana 上公开可查。在
        <a href="https://solscan.io" {...EXTERNAL_LINK_PROPS}>
          Solscan
        </a>
        （或任何 Solana 区块浏览器）上打开交易签名，即可查看账户、代币流动和程序调用。
      </p>
      <p>
        示例交易（仅作说明，并非你的真实存入）：
        <a href={DOCS_EXAMPLE_TX} {...EXTERNAL_LINK_PROPS}>
          示例交易
        </a>
        。
      </p>

      <h2>开设你的第一个仓位</h2>
      <ol>
        <li>
          在<Link href={APP_ROUTES.home}>应用（英文）</Link>中连接 Solana 或 EVM 钱包。
        </li>
        <li>
          浏览<Link href={zh(APP_ROUTES.rwaPairs)}>流动性池</Link>（Raydium、Meteora 和 Robinhood Chain），或在
          <Link href={APP_ROUTES.home}>持仓（英文）</Link>中选择一个已有仓位。
        </li>
        <li>
          查看报价、估算手续费和区间。确认前请阅读<Link href={zh(DOCS_ROUTES.risks)}>风险说明</Link>。
        </li>
        <li>在钱包中批准一次。发送前，我们会再次模拟交易，确保结果与你看到的一致。</li>
      </ol>
      <p>
        应用中的手续费 APR 数据是估算，参见<Link href={zh(DOCS_ROUTES.feeApr)}>手续费 APR</Link>。费用规则见
        <Link href={zh(DOCS_ROUTES.fees)}>手续费（英文）</Link>。你可以随时退出，参见
        <Link href={zh(DOCS_ROUTES.withdraw)}>随时提取</Link>。
      </p>

      <h2>关于我们</h2>
      <p>
        SoFinance 是一个非托管的 LP 工具包，起步于 Colosseum 黑客松赛道。无论你使用应用还是 AI 助手，都适用同样的检查：预览、你的签名、最后一次检查，然后发送。
      </p>
      <ul>
        <li>
          在线应用：
          <a href="https://sofinancelab.xyz" {...EXTERNAL_LINK_PROPS}>
            sofinancelab.xyz
          </a>
        </li>
        <li>
          Colosseum 项目：
          <a href="https://colosseum.com/arena/projects/16410" {...EXTERNAL_LINK_PROPS}>
            项目 16410
          </a>
        </li>
        <li>
          在 X 上关注我们：
          <a href="https://x.com/SoFinancelab" {...EXTERNAL_LINK_PROPS}>
            @SoFinancelab
          </a>
        </li>
      </ul>
      <p>
        你签名的交易都可以在 Solscan 上验证。SoFinance 不持有密钥，也不托管你的仓位 NFT。
      </p>
    </>
  );
}

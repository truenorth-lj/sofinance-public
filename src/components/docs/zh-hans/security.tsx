import Link from "next/link";
import { localizedHref } from "@/i18n/links";
import { DOCS_EXAMPLE_TX } from "@/lib/docs-nav";
import { APP_ROUTES, DOCS_ROUTES } from "@/lib/public-urls";
import { EXTERNAL_LINK_PROPS } from "@/lib/social-links";

const zh = (path: string) => localizedHref(path, "zh-hans");

/** `/zh-hans/docs/security`: 1:1 translation of `app/[locale]/docs/security/page.tsx`. */
export function ZhHansDocsSecurity() {
  return (
    <>
      <h2>非托管的设计</h2>
      <p>
        SoFinance 不持有你的私钥，也不托管你的代币。AI 助手或我们的服务器可以为你准备交易，但只有你的钱包可以批准它。
      </p>
      <ul>
        <li>资金和仓位 NFT 始终在你的钱包中。</li>
        <li>每一个会改变状态的流程都需要你的签名。</li>
        <li>
          发送前，我们会再次模拟交易，确保结果与你看到的一致。
        </li>
      </ul>

      <h2>在 Solscan 上验证</h2>
      <p>
        代币流动都在链上。把任意交易签名粘贴到{" "}
        <a href="https://solscan.io" {...EXTERNAL_LINK_PROPS}>
          Solscan
        </a>
        ，即可确认发生了哪些转移。示例交易（仅作说明）：
        <a href={DOCS_EXAMPLE_TX} {...EXTERNAL_LINK_PROPS}>
          示例交易
        </a>
        。
      </p>

      <h2>仓位 NFT 的可移植性</h2>
      <p>
        开仓会把一个 Raydium 仓位 NFT 放入你的钱包。即使本网站下线，你仍然可以通过 Raydium 提取或管理这个 NFT。详情：
        <Link href={zh(DOCS_ROUTES.withdraw)}>随时提取</Link>。
      </p>

      <h2>这并不能消除什么</h2>
      <p>
        非托管不等于没有风险。智能合约、发行方冻结权限、Token-2022 功能以及市场风险依然存在，参见
        <Link href={zh(DOCS_ROUTES.risks)}>风险说明</Link>。
      </p>

      <h2>亲自试试</h2>
      <p>
        SoFinance 是一个诞生于黑客松、已上线运行的工具包。你可以亲自使用<Link href={APP_ROUTES.home}>应用（英文）</Link>，或
        <Link href={APP_ROUTES.ai}>使用 AI（英文）</Link>，让助手准备由你批准的交易。如果你是新用户，请从
        <Link href={zh(DOCS_ROUTES.gettingStarted)}>入门</Link>开始。
      </p>
    </>
  );
}

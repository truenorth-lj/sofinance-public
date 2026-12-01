import Link from "next/link";
import { localizedHref } from "@/i18n/links";
import { DOCS_ROUTES } from "@/lib/public-urls";
import { EXTERNAL_LINK_PROPS } from "@/lib/social-links";

const zh = (path: string) => localizedHref(path, "zh-hans");

/** `/zh-hans/docs/withdraw`: 1:1 translation of `app/[locale]/docs/withdraw/page.tsx`. */
export function ZhHansDocsWithdraw() {
  return (
    <>
      <h2>随时提取</h2>
      <p>
        你可以随时在应用中减少或关闭仓位。SoFinance 不设锁定期。所需时间主要是 Solana 的确认时间（通常几秒，等待最终确认可能稍久一些），如果转换需要后续交易，还要加上第二步的时间。
      </p>

      <h2>我会收到什么？</h2>
      <p>你在提取面板中选择接收方式：</p>
      <ul>
        <li>
          <strong className="font-medium text-cream">USDC</strong>（默认）：池子代币（以及适用的手续费）兑换为 USDC。
        </li>
        <li>
          <strong className="font-medium text-cream">SOL</strong> 或某个池子代币：在路由允许时转换为该代币。
        </li>
        <li>
          <strong className="font-medium text-cream">原始代币</strong>：你收到两种池子代币，不经过 SoFinance 的转换兑换（协议转换费为 0）。
        </li>
      </ul>
      <p>
        提取 100% 会关闭仓位，并把它的 SOL 账户押金退还给你。
      </p>

      <h2>一笔交易还是两笔？</h2>
      <p>
        当提取和兑换可以放进同一笔交易时，提取以
        <strong className="font-medium text-cream">一笔原子交易</strong>完成。如果对一笔 Solana 交易来说太大，应用会拆分为
        <strong className="font-medium text-cream">两步</strong>：先把代币提取到你的钱包，再用第二笔签名交易进行转换。签名前，预览会告诉你适用哪种方式。
      </p>
      <p>
        转换手续费和网络费仍按<Link href={zh(DOCS_ROUTES.fees)}>手续费（英文）</Link>中的说明收取。价格影响较大时，可能需要额外确认。
      </p>

      <h2>如果 SoFinance 消失了</h2>
      <p>
        你的仓位是钱包中的一个<strong className="font-medium text-cream">标准 Raydium 仓位 NFT</strong>。你可以不通过 SoFinance，直接在 Raydium 上管理或提取流动性。本网站是交易构建和广播的辅助工具，不是托管方。
      </p>
      <p>
        Raydium：
        <a href="https://raydium.io" {...EXTERNAL_LINK_PROPS}>
          raydium.io
        </a>
        。更多关于托管的内容：<Link href={zh(DOCS_ROUTES.security)}>安全与非托管</Link>。
      </p>
    </>
  );
}

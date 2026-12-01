import Link from "next/link";
import { localizedHref } from "@/i18n/links";
import { DOCS_ROUTES } from "@/lib/public-urls";

const zh = (path: string) => localizedHref(path, "zh-hans");

/** `/zh-hans/docs/risks`: 1:1 translation of `app/[locale]/docs/risks/page.tsx`. */
export function ZhHansDocsRisks() {
  return (
    <>
      <h2>我会亏损吗？</h2>
      <p>会。提供流动性并非没有风险。简单的例子：</p>
      <ul>
        <li>
          <strong className="font-medium text-cream">价格朝不利于配对的方向变动</strong>：即使是同一资产的封装版本，两种代币也可能出现暂时的溢价或折价。随着价格变动，仓位中两种代币的比例会发生变化。
        </li>
        <li>
          <strong className="font-medium text-cream">超出区间不收取手续费</strong>：当池子价格处于你的区间之外时，在价格回到区间或你更改区间之前，该仓位不收取交易手续费。
        </li>
        <li>
          <strong className="font-medium text-cream">无常损失（IL）</strong>：与单纯持有代币相比，当相对价格变动时，LP 的表现可能更差。手续费收入可能抵消、也可能无法抵消这部分差距。
        </li>
        <li>
          <strong className="font-medium text-cream">转换 / 退出成本</strong>：兑换进出池子（包括提取为 USDC）需要支付兑换手续费、较大金额时的部分价格差，以及按兑换或转换部分收取的 SoFinance 10 bps 协议费。对你收取的交易手续费不另收绩效费。参见
          <Link href={zh(DOCS_ROUTES.fees)}>手续费（英文）</Link>。
        </li>
      </ul>
      <p>
        APR 提示和配对卡片会链接到这里以及<Link href={zh(DOCS_ROUTES.feeApr)}>手续费 APR</Link>，因为手续费 APR 估算不考虑无常损失和成本。
      </p>

      <h2>我们无法控制的风险</h2>
      <ul>
        <li>
          <strong className="font-medium text-cream">智能合约风险</strong>：Raydium、Jupiter 兑换路由、代币程序以及相关的链上程序可能存在漏洞或出现意外行为。
        </li>
        <li>
          <strong className="font-medium text-cream">xStock / 发行方控制</strong>：一些池子代币使用 Token-2022，可能保留冻结或其他发行方权限。即使 SoFinance 是非托管的，冻结也可能阻止转账、存入或提取。
        </li>
        <li>
          <strong className="font-medium text-cream">地区与合规限制</strong>：代币发行方、交易场所或当地法律可能限制谁可以持有或交易某些资产。这不在 SoFinance 的控制范围内。
        </li>
        <li>
          <strong className="font-medium text-cream">网络状况</strong>：Solana 网络拥堵或兑换价格不佳，都可能使结果与预览不同。
        </li>
      </ul>

      <h2 id="robinhood-chain">Robinhood Chain 池子</h2>
      <p>
        Robinhood Chain（链 ID 4663）上的池子与 Solana 池子的运作方式不同。它们特有的方面：
      </p>
      <ul>
        <li>
          <strong className="font-medium text-cream">你持有什么</strong>：每个仓位都是一个标准的 Uniswap v4 仓位 NFT，由 Uniswap v4 PositionManager 铸造到你自己的钱包。谁持有这个 NFT，谁就控制这个仓位，所以转走它或失去钱包访问权限，就意味着失去这个仓位。
        </li>
        <li>
          <strong className="font-medium text-cream">配对</strong>：每个池子把一个 Robinhood 代币与一个 Ondo 代币配对。它们来自不同的发行方，彼此之间可能以溢价或折价交易。
        </li>
        <li>
          <strong className="font-medium text-cream">动态手续费</strong>：池子使用 StablePairHook，它为每笔兑换设定交易手续费。你之后收取的手续费可能与任何估算显示的不同。开仓流程中的 7 天区间估算仅适用于 Solana；参见
          <Link href={zh(DOCS_ROUTES.feeApr)}>手续费 APR</Link>。
        </li>
        <li>
          <strong className="font-medium text-cream">可升级的 hook</strong>：hook 合约可以升级。控制升级的管理员角色由单个外部账户钱包持有，而不是多签合约。如果 hook 的代码或池子的手续费设置与 SoFinance 检查过的版本不同，SoFinance 会停止在该池子开设新仓位。关闭已有仓位仍然可用。
        </li>
        <li>
          <strong className="font-medium text-cream">Hook 与关闭仓位</strong>：hook 会在池子创建、添加流动性和兑换时运行。它没有在移除流动性时运行的权限。在 Uniswap v4 中，这些权限由 hook 的地址决定，因此升级无法添加这些权限。
        </li>
        <li>
          <strong className="font-medium text-cream">智能合约风险</strong>：Uniswap v4（PoolManager、PositionManager、Permit2）、hook 和代币合约可能存在漏洞或出现意外行为。
        </li>
        <li>
          <strong className="font-medium text-cream">授权与签名</strong>：开仓需要一个 Permit2 签名和一笔交易。你第一次存入某种代币时，钱包还会为该代币授权 Permit2：这是一次性的无限额授权。每次开仓仍需要针对确切金额单独签名。
        </li>
        <li>
          <strong className="font-medium text-cream">成本与价格限制</strong>：当你存入资金的一部分被兑换成另一种池子代币时，SoFinance 按兑换返回的代币收取 10 bps。关闭仓位只需一笔交易，没有 SoFinance 费用，返还两种池子代币，不提供 USDC 选项。网络费以 ETH 支付。如果在你的交易上链前价格越过价格保护限制，交易会失败。参见
          <Link href={zh(DOCS_ROUTES.fees)}>手续费（英文）</Link>。
        </li>
        <li>
          <strong className="font-medium text-cream">代币发行方</strong>：Robinhood 和 Ondo 代币由各自的发行方发行。发行方能对其代币做什么，请参阅发行方条款。
        </li>
        <li>
          <strong className="font-medium text-cream">链上查看</strong>：你的仓位和每一笔交易都可以在 Robinhood Chain 浏览器 robinhoodchain.blockscout.com 上查询。
        </li>
      </ul>
    </>
  );
}

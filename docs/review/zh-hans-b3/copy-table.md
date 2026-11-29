# B3 copy table (English source → 简体中文)

Generated from the code on the PR head; numbers are en-US in both columns.

## /use-cases/tsla-same-stock-lp → /zh-hans/use-cases/tsla-same-stock-lp

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 1 | label | TSLA same-stock LP | TSLA 同股票 LP |
| 2 | metaTitle | TSLA same-stock LP: TSLA/TSLAx pools on Meteora and Raydium | TSLA 同股票 LP：Meteora 和 Raydium 上的 TSLA/TSLAx 池 |
| 3 | metaDescription | How to provide liquidity to a Tesla same-stock pool (TSLA/TSLAx) on Solana with SoFinance: what the pool is, why volume vs TVL matters, step-by-step open, and risks. | 如何通过 SoFinance 在 Solana 上为特斯拉同股票池（TSLA/TSLAx）提供流动性：池子是什么、交易量与 TVL 为何重要、开仓步骤和风险。 |
| 4 | heroLabel | Use case | 使用案例 |
| 5 | title | Tesla same-stock LP: TSLA / TSLAx | 特斯拉同股票 LP：TSLA / TSLAx |
| 6 | intro | Pair Backpack Securities' TSLA with the xStocks TSLAx token in one pool and collect trading fees from swaps between them. Self-custodial: you sign every transaction. | 把 Backpack Securities 的 TSLA 与 xStocks 的 TSLAx 代币放进同一个池子，从两者之间的兑换中收取交易手续费。自托管：每笔交易都由你签名。 |
| 7 | #what Q | What is the TSLA same-stock pool? | 什么是 TSLA 同股票池？ |
| 8 | #what p1 | The TSLA same-stock pool is a liquidity pool where both tokens are Tesla stock from two issuers: TSLA from Backpack Securities and TSLAx from xStocks, on Solana. SoFinance lists a TSLA/TSLAx pool on Meteora DLMM and one on Raydium CLMM. On Robinhood Chain, a Uniswap v4 pool pairs the Robinhood TSLA token with the Ondo Global Markets version, TSLAon. | TSLA 同股票池是一种流动性池，池中两种代币都是来自两家发行方的特斯拉股票：Solana 上来自 Backpack Securities 的 TSLA 和来自 xStocks 的 TSLAx。SoFinance 列出了 Meteora DLMM 上的一个 TSLA/TSLAx 池和 Raydium CLMM 上的一个。在 Robinhood Chain 上，一个 Uniswap v4 池把 Robinhood TSLA 代币与其 Ondo Global Markets 版本 TSLAon 配对。 |
| 9 | #why-swaps Q | Why do traders swap between TSLA and TSLAx? | 交易者为什么在 TSLA 和 TSLAx 之间兑换？ |
| 10 | #why-swaps p1 | Traders swap between TSLA and TSLAx because the two tokens come from different issuers, with different venues, buyers and redemption routes, so their prices drift slightly apart. Arbitrage and routing swaps close that gap, and every swap pays the pool fee to the LPs whose range is active. Because both tokens track the same share, the pool price usually stays in a narrow band, which makes narrow ranges practical. Some tokens use a share multiplier, so the fair pool price can sit slightly away from 1. | 交易者在 TSLA 和 TSLAx 之间兑换，是因为两种代币来自不同的发行方，交易场所、买家和赎回途径都不同，因此价格会略微偏离。套利和路由兑换会弥合这一差距，每笔兑换都会向区间有效的 LP 支付池子手续费。由于两种代币追踪同一股份，池子价格通常停留在窄幅区间内，这让窄区间切实可行。部分代币使用股份乘数，因此池子的合理价格可能略微偏离 1。 |
| 11 | #volume-tvl Q | Why does volume compared with TVL matter for a TSLA pool? | 为什么交易量与 TVL 之比对 TSLA 池很重要？ |
| 12 | #volume-tvl p1 | Volume relative to TVL is the main driver of how many trading fees each dollar of liquidity collects: fees come from volume and are shared across the liquidity active at the current price. A pool with high volume on low TVL spreads more fees across each dollar; a pool with little volume collects little, whatever its fee tier. | 交易量相对于 TVL 的比例，是决定每一美元流动性能收取多少交易手续费的主要因素：手续费来自交易量，并在当前价格上有效的流动性之间分配。交易量高而 TVL 低的池子，每一美元分到的手续费更多；交易量很少的池子，无论费率档位如何，收取的都很少。 |
| 13 | #volume-tvl p2 | Snapshot (24h window, pools-page snapshot of 14 November 2026, 12:16 UTC): | 快照（24h 时间窗口，2026年11月14日 12:16 UTC 的流动性池页面快照）： |
| 14 | #volume-tvl ul3 | • Meteora DLMM TSLA/TSLAx, 0.01% fee tier: about $121.7k of 24h volume on about $47.2k TVL.<br>• Raydium CLMM TSLA/TSLAx, 0.05% fee tier: about $160 of 24h volume on about $2.2k TVL. | • Meteora DLMM TSLA/TSLAx，0.01% 费率档位：约 $121.7k 的 24h 交易量，TVL 约 $47.2k。<br>• Raydium CLMM TSLA/TSLAx，0.05% 费率档位：约 $160 的 24h 交易量，TVL 约 $2.2k。 |
| 15 | #volume-tvl p4 | These figures change every day, and a single day is noisy; the pools page shows the current 7-day range APR for each pool. Fees not guaranteed. | 这些数字每天都在变化，单日数据波动很大；流动性池页面显示每个池子当前的 7 天区间 APR。手续费不保证。 |
| 16 | #how-to-open Q | How do I open a TSLA/TSLAx position on SoFinance? | 如何在 SoFinance 上开设 TSLA/TSLAx 仓位？ |
| 17 | #how-to-open p1 | You open a TSLA/TSLAx position from the SoFinance pools page in a few steps, and your wallet signs once to open it. | 你可以在 SoFinance 流动性池页面通过几个步骤开设 TSLA/TSLAx 仓位，钱包只需签名一次即可开仓。 |
| 18 | #how-to-open ol2 | 1. Open sofinancelab.xyz/pools and search for TSLA.<br>2. Choose the Meteora or Raydium TSLAx/TSLA pool and press Open position.<br>3. Connect a Solana wallet such as Phantom.<br>4. Pick what to deposit (SOL, USDC, TSLA or TSLAx) and how much. If you deposit one token, part of it is swapped into the other side, with the 0.10% fee on the swapped part.<br>5. Review the suggested range preset and the preview: estimated fee APR (7-day window), every cost, and what you will hold.<br>6. Press Add liquidity and approve in your wallet. The app simulates the transaction again before sending it. | 1. 打开 sofinancelab.xyz/pools，搜索 TSLA。<br>2. 选择 Meteora 或 Raydium 的 TSLAx/TSLA 池，点击 Open position。<br>3. 连接 Phantom 等 Solana 钱包。<br>4. 选择要存入的资产（SOL、USDC、TSLA 或 TSLAx）及金额。如果只存入一种代币，其中一部分会兑换成另一边，兑换部分收取 0.10% 的费用。<br>5. 查看建议的区间预设和预览：估算手续费 APR（7 天时间窗口）、每一项成本，以及你将持有的资产。<br>6. 点击 Add liquidity 并在钱包中批准。应用在发送前会再次模拟这笔交易。 |
| 19 | #range Q | Which range should I pick for TSLA/TSLAx? | TSLA/TSLAx 应该选择哪个区间？ |
| 20 | #range p1 | SoFinance scores 4 range presets (Micro, Tight, Standard and Wide) on the last 7 days of fee data for the amount you enter and highlights the one with the highest estimated fee APR; you can pick another preset or type a custom range. On Meteora the presets map to the pool's price bins, so two of them can merge into one. | SoFinance 会根据你输入的金额，用最近 7 天的手续费数据为 4 种区间预设（Micro、Tight、Standard 和 Wide）评分，并突出显示估算手续费 APR 最高的一种；你也可以选择其他预设，或输入自定义区间。在 Meteora 上，预设会映射到池子的价格 bin，因此其中两个可能合并为一个。 |
| 21 | #range p2 | The 7-day estimate assumes recent volume continues and ignores impermanent loss and your costs. Not a prediction. Fees not guaranteed. There is no auto-rebalance: if the pool price leaves your range, the position collects no trading fees until the price comes back or you withdraw and open a new range. | 7 天估算假设近期交易量持续，不考虑无常损失和你的成本。非价格预测。手续费不保证。SoFinance 不会自动再平衡：如果池子价格离开你的区间，仓位将不再收取任何交易手续费，直到价格回到区间内，或你提取后重新开设一个区间。 |
| 22 | #compound Q | Can I compound the trading fees from a TSLA position? | 可以复投 TSLA 仓位收取的交易手续费吗？ |
| 23 | #compound p1 | Yes, on Solana: One-click compound is available for Raydium and Meteora positions on Solana; Robinhood Chain positions have no compound. Compound adds collected trading fees back into the same position and charges 0.10% only on the part swapped to rebalance. | 可以，在 Solana 上：Solana 上的 Raydium 和 Meteora 仓位支持一键复投（将已收取的手续费加回仓位）；Robinhood Chain 仓位不支持复投。复投会把已收取的交易手续费加回同一仓位，只对为再平衡而兑换的部分收取 0.10%。 |
| 24 | #risks Q | What are the risks of a TSLA same-stock LP position? | TSLA 同股票 LP 仓位有哪些风险？ |
| 25 | #risks p1 | A TSLA same-stock position can lose money: its value moves with Tesla's share price, and LP adds its own risks on top. | TSLA 同股票仓位可能亏损：它的价值随特斯拉股价变动，LP 还会在此之上带来自身的风险。 |
| 26 | #risks ul2 | • Tesla price risk: both tokens track TSLA, so the position's dollar value rises and falls with the stock.<br>• Out of range: if the TSLA/TSLAx price leaves your range, the position collects no trading fees and holds only one of the two tokens.<br>• Impermanent loss: a premium or discount between TSLA and TSLAx shifts your position toward the cheaper token.<br>• Issuer controls: both tokens are Token-2022 tokens whose issuers keep a freeze authority, which can block transfers.<br>• Smart contract and network risk in Meteora, Raydium, Jupiter and Solana.<br>• Eligibility: xStocks are not offered to US persons or in some other countries. | • 特斯拉价格风险：两种代币都追踪 TSLA，因此仓位的美元价值随股票涨跌。<br>• 超出区间：如果 TSLA/TSLAx 价格离开你的区间，仓位不收取交易手续费，并且只持有两种代币中的一种。<br>• 无常损失：TSLA 与 TSLAx 之间的溢价或折价会让你的仓位偏向较便宜的代币。<br>• 发行方控制：两种代币都是 Token-2022 代币，其发行方保留冻结权限，可以阻止转账。<br>• Meteora、Raydium、Jupiter 和 Solana 的智能合约风险与网络风险。<br>• 资格：xStocks 不向美国人士提供，在部分其他国家也不提供。 |
| 27 | related 1 | Live pools and 7-day APR → /pools | 实时流动性池与 7 天 APR → /pools |
| 28 | related 2 | How to open an LP position → /learn/how-to-open-an-lp-position | 如何开设 LP 仓位 → /learn/how-to-open-an-lp-position |
| 29 | related 3 | Impermanent loss on same-stock pools → /learn/impermanent-loss-on-same-stock-pools | 同股票池的无常损失 → /learn/impermanent-loss-on-same-stock-pools |
| 30 | related 4 | Risks → /docs/risks | 风险说明 → /docs/risks |

## /use-cases/spcx-same-stock-lp → /zh-hans/use-cases/spcx-same-stock-lp

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 31 | label | SPCX same-stock LP | SPCX 同股票 LP |
| 32 | metaTitle | SPCX same-stock LP: SPCX/SPCXx pools on Raydium and Meteora | SPCX 同股票 LP：Raydium 和 Meteora 上的 SPCX/SPCXx 池 |
| 33 | metaDescription | How to provide liquidity to the SpaceX same-stock pool (SPCX/SPCXx) on Solana with SoFinance: the pools, why volume vs TVL matters, step-by-step open, and risks. | 通过 SoFinance 在 Solana 上为 SpaceX 同股票池（SPCX/SPCXx）提供流动性：有哪些池子、交易量与 TVL 为何重要、开仓与风险。 |
| 34 | heroLabel | Use case | 使用案例 |
| 35 | title | SpaceX same-stock LP: SPCX / SPCXx | SpaceX 同股票 LP：SPCX / SPCXx |
| 36 | intro | Pair Backpack Securities' SPCX with the xStocks SPCXx token in one pool and collect trading fees from swaps between them. Self-custodial: you sign every transaction. | 把 Backpack Securities 的 SPCX 与 xStocks 的 SPCXx 代币放进同一个池子，从两者之间的兑换中收取交易手续费。自托管：每笔交易都由你签名。 |
| 37 | #what Q | What is the SPCX same-stock pool? | 什么是 SPCX 同股票池？ |
| 38 | #what p1 | The SPCX same-stock pool pairs two tokens that track the same SpaceX share: SPCX from Backpack Securities and SPCXx from xStocks, on Solana. SoFinance lists SPCX/SPCXx pools on Raydium CLMM (two fee tiers) and on Meteora DLMM. On Robinhood Chain, a Uniswap v4 pool pairs the Robinhood SPCX token with its Ondo Global Markets version. | SPCX 同股票池把追踪同一 SpaceX 股份的两种代币配对：Solana 上来自 Backpack Securities 的 SPCX 和来自 xStocks 的 SPCXx。SoFinance 列出了 Raydium CLMM（两个费率档位）和 Meteora DLMM 上的 SPCX/SPCXx 池。在 Robinhood Chain 上，一个 Uniswap v4 池把 Robinhood SPCX 代币与其 Ondo Global Markets 版本配对。 |
| 39 | #volume-tvl Q | Why does volume compared with TVL matter for SPCX pools? | 为什么交易量与 TVL 之比对 SPCX 池很重要？ |
| 40 | #volume-tvl p1 | Volume relative to TVL decides how many trading fees each dollar of liquidity collects, so the same pair can look very different in each pool. Fees come from swaps and are shared across the liquidity active at the current price. | 交易量相对于 TVL 的比例决定每一美元流动性能收取多少交易手续费，因此同一配对在不同池子里的表现可能差别很大。手续费来自兑换，并在当前价格上有效的流动性之间分配。 |
| 41 | #volume-tvl p2 | Snapshot (24h window, pools-page snapshot of 14 November 2026, 12:16 UTC): | 快照（24h 时间窗口，2026年11月14日 12:16 UTC 的流动性池页面快照）： |
| 42 | #volume-tvl ul3 | • Raydium CLMM SPCX/SPCXx, 0.01% fee tier: about $316.4k of 24h volume on about $246.6k TVL.<br>• Meteora DLMM SPCX/SPCXx, 0.01% fee tier: about $38.3k of 24h volume on about $29.3k TVL.<br>• Raydium CLMM SPCX/SPCXx, 0.05% fee tier: about $430 of 24h volume on about $4.9k TVL. | • Raydium CLMM SPCX/SPCXx，0.01% 费率档位：约 $316.4k 的 24h 交易量，TVL 约 $246.6k。<br>• Meteora DLMM SPCX/SPCXx，0.01% 费率档位：约 $38.3k 的 24h 交易量，TVL 约 $29.3k。<br>• Raydium CLMM SPCX/SPCXx，0.05% 费率档位：约 $430 的 24h 交易量，TVL 约 $4.9k。 |
| 43 | #volume-tvl p4 | A higher fee tier does not help if swaps route elsewhere. These figures change every day; the pools page shows the current 7-day range APR for each pool. Fees not guaranteed. | 如果兑换被路由到别处，更高的费率档位并没有帮助。这些数字每天都在变化；流动性池页面显示每个池子当前的 7 天区间 APR。手续费不保证。 |
| 44 | #which-pool Q | Should I use the Raydium or the Meteora SPCX pool? | 应该使用 Raydium 还是 Meteora 的 SPCX 池？ |
| 45 | #which-pool p1 | Either works in SoFinance with the same steps; compare each pool's 7-day range APR, TVL and volume on the pools page, because the better pool changes over time. Raydium CLMM positions are standard Raydium position NFTs; Meteora DLMM positions are Meteora position accounts owned by your wallet. One-click compound is available for Raydium and Meteora positions on Solana; Robinhood Chain positions have no compound. | 两者在 SoFinance 中的步骤相同，都可以使用；请在流动性池页面比较每个池子的 7 天区间 APR、TVL 和交易量，因为哪个池子更好会随时间变化。Raydium CLMM 仓位是标准的 Raydium 仓位 NFT；Meteora DLMM 仓位是由你的钱包拥有的 Meteora 仓位账户。Solana 上的 Raydium 和 Meteora 仓位支持一键复投（将已收取的手续费加回仓位）；Robinhood Chain 仓位不支持复投。 |
| 46 | #how-to-open Q | How do I open an SPCX/SPCXx position on SoFinance? | 如何在 SoFinance 上开设 SPCX/SPCXx 仓位？ |
| 47 | #how-to-open p1 | You open an SPCX/SPCXx position from the SoFinance pools page, and your wallet signs once to open it. | 你可以在 SoFinance 流动性池页面开设 SPCX/SPCXx 仓位，钱包只需签名一次即可开仓。 |
| 48 | #how-to-open ol2 | 1. Open sofinancelab.xyz/pools and search for SPCX.<br>2. Choose a Raydium or Meteora SPCXx/SPCX pool and press Open position.<br>3. Connect a Solana wallet such as Phantom.<br>4. Pick what to deposit (SOL, USDC, SPCX or SPCXx) and how much. If you deposit one token, part of it is swapped into the other side, with the 0.10% fee on the swapped part.<br>5. Review the suggested range preset and the preview: estimated fee APR (7-day window), every cost, and what you will hold.<br>6. Press Add liquidity and approve in your wallet. The app simulates the transaction again before sending it. | 1. 打开 sofinancelab.xyz/pools，搜索 SPCX。<br>2. 选择 Raydium 或 Meteora 的 SPCXx/SPCX 池，点击 Open position。<br>3. 连接 Phantom 等 Solana 钱包。<br>4. 选择要存入的资产（SOL、USDC、SPCX 或 SPCXx）及金额。如果只存入一种代币，其中一部分会兑换成另一边，兑换部分收取 0.10% 的费用。<br>5. 查看建议的区间预设和预览：估算手续费 APR（7 天时间窗口）、每一项成本，以及你将持有的资产。<br>6. 点击 Add liquidity 并在钱包中批准。应用在发送前会再次模拟这笔交易。 |
| 49 | #range Q | Which range should I pick for SPCX/SPCXx? | SPCX/SPCXx 应该选择哪个区间？ |
| 50 | #range p1 | SoFinance scores 4 range presets (Micro, Tight, Standard and Wide) on the last 7 days of fee data for the amount you enter and highlights the one with the highest estimated fee APR; you can pick another preset or type a custom range. Narrow presets show a higher estimate and leave range more often. | SoFinance 会根据你输入的金额，用最近 7 天的手续费数据为 4 种区间预设（Micro、Tight、Standard 和 Wide）评分，并突出显示估算手续费 APR 最高的一种；你也可以选择其他预设，或输入自定义区间。较窄的预设显示更高的估算，也更常离开区间。 |
| 51 | #range p2 | The estimate assumes recent volume continues and ignores impermanent loss and your costs. Not a prediction. Fees not guaranteed. There is no auto-rebalance: if the pool price leaves your range, the position collects no trading fees until the price comes back or you withdraw and open a new range. | 该估算假设近期交易量持续，不考虑无常损失和你的成本。非价格预测。手续费不保证。SoFinance 不会自动再平衡：如果池子价格离开你的区间，仓位将不再收取任何交易手续费，直到价格回到区间内，或你提取后重新开设一个区间。 |
| 52 | #risks Q | What are the risks of an SPCX same-stock LP position? | SPCX 同股票 LP 仓位有哪些风险？ |
| 53 | #risks p1 | An SPCX same-stock position can lose money: its value follows the SPCX tokens' price, and LP adds its own risks. | SPCX 同股票仓位可能亏损：它的价值跟随 SPCX 代币的价格，LP 还会带来自身的风险。 |
| 54 | #risks ul2 | • Price risk: both tokens track the same share, so the position's dollar value moves with it.<br>• Out of range: if the SPCX/SPCXx price leaves your range, the position collects no trading fees and holds only one token.<br>• Impermanent loss: a premium or discount between SPCX and SPCXx shifts your position toward the cheaper token.<br>• Issuer controls: Token-2022 stock tokens can keep a freeze authority that can block transfers.<br>• Smart contract and network risk in Raydium, Meteora, Jupiter and Solana.<br>• Eligibility: xStocks are not offered to US persons or in some other countries. | • 价格风险：两种代币追踪同一股份，因此仓位的美元价值随之变动。<br>• 超出区间：如果 SPCX/SPCXx 价格离开你的区间，仓位不收取交易手续费，并且只持有一种代币。<br>• 无常损失：SPCX 与 SPCXx 之间的溢价或折价会让你的仓位偏向较便宜的代币。<br>• 发行方控制：Token-2022 股票代币可能保留冻结权限，可以阻止转账。<br>• Raydium、Meteora、Jupiter 和 Solana 的智能合约风险与网络风险。<br>• 资格：xStocks 不向美国人士提供，在部分其他国家也不提供。 |
| 55 | related 1 | Live pools and 7-day APR → /pools | 实时流动性池与 7 天 APR → /pools |
| 56 | related 2 | What is a same-stock LP pool? → /learn/what-is-a-same-stock-lp-pool | 什么是同股票 LP 池？ → /learn/what-is-a-same-stock-lp-pool |
| 57 | related 3 | How to open an LP position → /learn/how-to-open-an-lp-position | 如何开设 LP 仓位 → /learn/how-to-open-an-lp-position |
| 58 | related 4 | Risks → /docs/risks | 风险说明 → /docs/risks |

## /learn index (changed in B3)

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 59 | subline | Short guides that answer the common questions first: what a same-stock pool is, how to open a position, impermanent loss, pricing, and worked use cases. | 简短教程，先回答最常见的问题：什么是同股票池、如何开仓、无常损失、定价，以及具体使用案例。定价页面目前只有英文版。 |
| 60 | use-case group | Use cases | 使用案例 |
| 61 | docs sidebar /use-cases/tsla-same-stock-lp | TSLA same-stock LP | TSLA 同股票 LP |
| 62 | docs sidebar /use-cases/spcx-same-stock-lp | SPCX same-stock LP | SPCX 同股票 LP |

## /pools list and /pools/[slug] (src/lib/pools-copy.ts; functions shown with sample arguments)

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 63 | meta.title | Liquidity pools on Solana and Robinhood Chain | Solana 与 Robinhood Chain 上的流动性池 |
| 64 | meta.description | Live list of liquidity pools: Raydium CLMM and Meteora DLMM on Solana, and Uniswap v4 on Robinhood Chain, with fee tier, TVL and 24h volume. | 实时流动性池列表：Solana 上的 Raydium CLMM 和 Meteora DLMM，以及 Robinhood Chain 上的 Uniswap v4，含费率档位、TVL 和 24h 交易量。 |
| 65 | h1 | Pools | 流动性池 |
| 66 | heading | Liquidity pools on Solana and Robinhood Chain | Solana 与 Robinhood Chain 上的流动性池 |
| 67 | listName | Liquidity pools | 流动性池 |
| 68 | intro | Raydium CLMM and Meteora DLMM on Solana, and Uniswap v4 on Robinhood Chain. Estimated from the past 7 days' average volume and LP net fees, for a $1,000 deposit in the best range. Not a prediction. Fees not guaranteed. | Solana 上的 Raydium CLMM 和 Meteora DLMM，以及 Robinhood Chain 上的 Uniswap v4。根据过去 7 天的平均交易量和 LP 净手续费估算，按在最佳区间存入 $1,000 计算。非价格预测。手续费不保证。 |
| 69 | learn | Learn | 教程 |
| 70 | docsLink | How estimates work | 估算方法 |
| 71 | unavailable | The live list is temporarily unavailable. The interactive list below loads when JavaScript is on. | 实时列表暂时无法加载。开启 JavaScript 后，下方的交互式列表会加载。 |
| 72 | table.pool | Pool | 流动性池 |
| 73 | table.chain | Chain | 链 |
| 74 | table.dex | DEX | DEX |
| 75 | table.feeTier | Fee tier | 费率档位 |
| 76 | table.tvl | TVL | TVL |
| 77 | table.volume24h | 24h volume | 24h 交易量 |
| 78 | table.apr | 7d APR | 7 天 APR |
| 79 | table.link | Link | 链接 |
| 80 | table.openPool | Open pool | 打开流动性池 |
| 81 | toolbar.listHeading | Pool list | 流动性池列表 |
| 82 | toolbar.chain | Chain | 链 |
| 83 | toolbar.protocol | Protocol | 协议 |
| 84 | toolbar.minTvl | Min TVL | 最低 TVL |
| 85 | toolbar.tvlAny | TVL | TVL |
| 86 | toolbar.tvlAtLeast | TVL ≥ TSLAx/TSLA | TVL ≥ TSLAx/TSLA |
| 87 | toolbar.tvlCustom | Custom TVL… | 自定义 TVL… |
| 88 | toolbar.tvlCustomSr | Custom minimum TVL in USD | 自定义最低 TVL（美元） |
| 89 | toolbar.duplicatesTitle | When one protocol on one chain has several pools for the same two tokens, only the one with the highest estimated 7-day APR is shown. | 当同一条链上的同一协议有多个由相同两种代币组成的池子时，只显示估算 7 天 APR 最高的那一个。 |
| 90 | toolbar.showingDuplicates | Showing duplicates | 正在显示重复池 |
| 91 | toolbar.showDuplicates | Show duplicates (3) | 显示重复池（3） |
| 92 | toolbar.sortBy | Sort by | 排序方式 |
| 93 | toolbar.view | View | 视图 |
| 94 | toolbar.cards | Cards | 卡片 |
| 95 | toolbar.list | List | 列表 |
| 96 | toolbar.viewTitle | TSLAx/TSLA view | TSLAx/TSLA视图 |
| 97 | toolbar.refresh | Refresh | 刷新 |
| 98 | toolbar.searchLabel | Search token | 搜索代币 |
| 99 | toolbar.searchPlaceholder | Search tokens, e.g. SPCX or Tesla | 搜索代币，例如 SPCX 或 Tesla |
| 100 | toolbar.loading | Loading pools… | 正在加载流动性池… |
| 101 | toolbar.noMatch | No pools match these filters. | 没有符合这些筛选条件的流动性池。 |
| 102 | toolbar.shown | 3 pools shown | 显示 3 个流动性池 |
| 103 | columns.name | Pool | 流动性池 |
| 104 | columns.chain | Chain | 链 |
| 105 | columns.protocol | Protocol | 协议 |
| 106 | columns.apr7d | Est. APR · 7d | 估算 APR · 7 天 |
| 107 | columns.apr7dShort | Est. APR 7d | 估算 APR 7 天 |
| 108 | columns.tvl | TVL | TVL |
| 109 | columns.volume | 24h vol | 24h 交易量 |
| 110 | columns.about | About TSLAx/TSLA | 关于TSLAx/TSLA |
| 111 | columns.open | Open | 开仓 |
| 112 | apr.short | Est. APR · 7d | 估算 APR · 7 天 |
| 113 | apr.rangeLabel | TSLAx/TSLA-range APR | TSLAx/TSLA 区间 APR |
| 114 | apr.basedOnDays | based on 3 days of data | 基于 3 天的数据 |
| 115 | apr.aprHelp | Estimated from the past 7 days' average volume and LP net fees, for a $1,000 deposit in the best range. Not a prediction. Fees not guaranteed. | 根据过去 7 天的平均交易量和 LP 净手续费估算，按在最佳区间存入 $1,000 计算。非价格预测。手续费不保证。 |
| 116 | apr.cardHelp | Estimated from average volume and LP net fees, based on 3 days of data, for a $1,000 deposit in this range. Not a prediction. Fees not guaranteed. | 根据平均交易量和 LP 净手续费估算，基于 3 天的数据，按在此区间存入 $1,000 计算。非价格预测。手续费不保证。 |
| 117 | apr.lowConfidence |  Low confidence for this pool: thin or patchy recent trading. |  此池可信度较低：近期交易稀少或不连续。 |
| 118 | apr.aboutCard | About Est. highest range APR | 关于估算最高区间 APR |
| 119 | apr.tooNew | Too new | 太新 |
| 120 | apr.tooNewTitle | Too new. An APR shows once it has 1 complete day of data. | 太新。有 1 个完整日的数据后才会显示 APR。 |
| 121 | apr.tooNewNote | Too new for an APR: it shows once the pool has 1 complete day of data. | 太新，暂无 APR：池子有 1 个完整日的数据后才会显示。 |
| 122 | apr.delayed | Data delayed | 数据延迟 |
| 123 | apr.lowTvl | Low TVL | 低 TVL |
| 124 | apr.lowTvlTitle | Under $5k in the pool: a few trades can move this APR a lot, so it ranks below bigger pools. | 池内资金不足 $5k：几笔交易就可能大幅改变这个 APR，所以它排在更大的池子之后。 |
| 125 | apr.highestRange | Highest range | 最高区间 |
| 126 | apr.highestRangeHelp | The candidate range (Micro, Tight, Standard or Wide) with the highest estimated fee APR for this pool, from the days of data in this estimate; ties go to the wider range. A higher APR usually means a higher risk of leaving range. | 在这个池子的候选区间（Micro、Tight、Standard 或 Wide）中，根据本次估算所用天数的数据，估算手续费 APR 最高的区间；并列时取更宽的区间。APR 越高，通常意味着超出区间的风险越高。 |
| 127 | apr.aboutHighestRange | About Highest range | 关于最高区间 |
| 128 | card.tvl | TVL | TVL |
| 129 | card.volume | 24h vol | 24h 交易量 |
| 130 | card.fee | Fee | 费率 |
| 131 | card.calculate | Calculate | 计算 |
| 132 | card.calculateFor | Calculate for TSLAx/TSLA | 计算 TSLAx/TSLA |
| 133 | open.open | Open | 开仓 |
| 134 | open.openPosition | Open position | 开仓 |
| 135 | open.openPositionIn | Open position in TSLAx/TSLA | 在 TSLAx/TSLA 开仓 |
| 136 | open.whyDisabled | Why TSLAx/TSLA cannot be opened here | 为什么无法在此为 TSLAx/TSLA 开仓 |
| 137 | open.notSupported | Not supported yet | 暂不支持 |
| 138 | open.whyUnsupported | Why TSLAx/TSLA is not supported yet | 为什么暂不支持 TSLAx/TSLA |
| 139 | detail.home | Home | 首页 |
| 140 | detail.title | TSLAx / TSLA pool on Raydium CLMM | Raydium CLMM 上的 TSLAx / TSLA 流动性池 |
| 141 | detail.subline | Solana · Raydium CLMM · 25 bps fee tier | Solana · Raydium CLMM · 费率档位 25 bps |
| 142 | detail.metaTitle | Solana, 25 bps (Raydium CLMM) | Solana，25 bps（Raydium CLMM） |
| 143 | detail.metaDescription | TSLAx / TSLA same-stock pool on Raydium CLMM (Solana): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fees not guaranteed. | Raydium CLMM（Solana）上的 TSLAx / TSLA 同股票池：TVL、24h 交易量和估算的 7 天手续费 APR。非价格预测。手续费不保证。 |
| 144 | detail.metaDescription (curated crypto pool) | SOL / hSOL liquidity pool on Raydium CLMM (Solana): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fee income can vary. | Raydium CLMM（Solana）上的 SOL / hSOL 流动性池：TVL、24h 交易量和估算的 7 天手续费 APR。非价格预测。手续费收入会变化。 |
| 145 | detail.facts | Pool facts | 流动性池信息 |
| 146 | detail.pair | Pair | 交易对 |
| 147 | detail.chain | Chain | 链 |
| 148 | detail.dex | DEX | DEX |
| 149 | detail.feeTier | Fee tier | 费率档位 |
| 150 | detail.tvl | TVL | TVL |
| 151 | detail.volume24h | 24h volume | 24h 交易量 |
| 152 | detail.apr | 7d APR | 7 天 APR |
| 153 | detail.multiplier | Share multiplier | 份额乘数 |
| 154 | detail.allPools | All pools | 全部流动性池 |

## B2 pages whose /pools links now go to /zh-hans/pools

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 155 | content/zh-hans/blog/*.md (6 posts) | [流动性池页面（英文）](/pools), [… （英文）](/pools/<slug>) | [流动性池页面](/zh-hans/pools), [… ](/zh-hans/pools/<slug>) |
| 156 | /zh-hans/docs getting started | 浏览[流动性池（英文）](/pools) | 浏览[流动性池](/zh-hans/pools) |

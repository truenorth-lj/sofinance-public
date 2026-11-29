# B1 copy table: English source vs 简体中文

One row per string, paragraph or list item, in page order, for PM line-by-line review. Generated from the code (`node_modules/.bin/tsx` over `src/lib/guides*.ts`, `content/**/lp-position-out-of-range.md` and the `chrome` / `guides` catalogs), so it is exactly what ships. Region line and Terms text are not translated (legal PR).

## Catalog `chrome` (src/i18n/messages/*/chrome.json)

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 1 | header.skipToContent | Skip to content | 跳到正文 |
| 2 | header.menu | Menu | 菜单 |
| 3 | header.sectionsNav | Sections | 栏目 |
| 4 | header.appNav | App | 应用 |
| 5 | header.pools | Pools | 流动性池 |
| 6 | header.portfolio | Portfolio | 持仓 |
| 7 | header.learn | Learn | 教程 |
| 8 | header.aiAgents | AI agents | AI 智能体 |
| 9 | header.blog | Blog | 博客 |
| 10 | footer.tagline | Self-custodial liquidity on Solana and Robinhood Chain | Solana 与 Robinhood Chain 上的自托管流动性 |
| 11 | footer.product | Product | 产品 |
| 12 | footer.pools | Pools | 流动性池 |
| 13 | footer.portfolio | Portfolio | 持仓 |
| 14 | footer.aiAgents | AI agents | AI 智能体 |
| 15 | footer.learnGroup | Learn | 学习 |
| 16 | footer.learn | Learn | 教程 |
| 17 | footer.docs | Docs | 文档 |
| 18 | footer.faq | FAQ | 常见问题 |
| 19 | footer.pricing | Pricing | 定价 |
| 20 | footer.blog | Blog | 博客 |
| 21 | footer.legal | Legal | 法律 |
| 22 | footer.risks | Risks | 风险说明 |
| 23 | footer.terms | Terms | 条款 |
| 24 | footer.elsewhere | Elsewhere | 其他渠道 |
| 25 | footer.llmsTxtTitle | Plain-text summary for AI assistants | 供 AI 助手使用的纯文本概要 |
| 26 | notFound.title | This page does not exist. | 此页面不存在。 |
| 27 | notFound.subline | Try the homepage, or open the pool list. | 请返回首页，或打开流动性池列表。 |

## Catalog `guides` (src/i18n/messages/*/guides.json)

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 28 | updated | Updated {date} | 更新于 {date} |
| 29 | relatedHeading | Related | 相关阅读 |
| 30 | relatedLabel | Related pages | 相关页面 |
| 31 | riskLine | Liquidity providing can lose money. Fee APR and volume figures come from recent windows and change daily. Fees not guaranteed. Not investment advice. | 提供流动性可能亏损。手续费 APR 与交易量数据来自近期时间窗口，每日变化。手续费不保证。不构成投资建议。 |
| 32 | readRisks | Read the <risks>risks</risks> before you open a position. | 开仓前请阅读<risks>风险说明（英文）</risks>。 |
| 33 | breadcrumbHome | Home | 首页 |
| 34 | breadcrumbLearn | Learn | 教程 |
| 35 | breadcrumbPricing | Pricing | 定价 |
| 36 | breadcrumbBlog | Blog | 博客 |
| 37 | blogEyebrow | Blog | 博客 |
| 38 | appCtaTitle | Open the app | 打开应用 |
| 39 | appCtaBody | Browse same-stock pools on Solana and Robinhood Chain, compare ranges (on Solana, picked from the past 7 days of fee data), and open a position from your own wallet. | 浏览 Solana 与 Robinhood Chain 上的同股票池，比较价格区间（在 Solana 上，基于过去 7 天的手续费数据挑选），并从你自己的钱包开仓。 |
| 40 | appCtaButton | Go to the app | 前往应用 |

## /learn index

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 41 | metaTitle | Learn: same-stock LP guides, pricing and use cases | 教程：同股票 LP 入门指南 |
| 42 | metaDescription | Beginner guides to same-stock liquidity pools: what they are, how to open a position on Raydium, Meteora or Robinhood Chain, impermanent loss, pricing and TSLA/SPCX use cases. | 同股票流动性池入门教程：什么是同股票池、如何在 Raydium、Meteora 或 Robinhood Chain 上开仓，以及无常损失。 |
| 43 | title | Same-stock LP, explained | 同股票 LP 入门讲解 |
| 44 | subline (zh adds the English-only note: please review) | Short guides that answer the common questions first: what a same-stock pool is, how to open a position, impermanent loss, pricing, and worked use cases. | 简短教程，先回答最常见的问题：什么是同股票池、如何开仓，以及无常损失。定价与使用案例页面目前只有英文版。 |
| 45 | group heading | Beginner guides | 入门教程 |
| 46 | group heading (zh only: links to the English-only guides) | Use cases / Pricing (groups) | 更多内容（英文） |
| 47 | link /fees | /fees | 定价（英文） |
| 48 | link /use-cases/tsla-same-stock-lp | /use-cases/tsla-same-stock-lp | TSLA 同股票 LP（英文） |
| 49 | link /use-cases/spcx-same-stock-lp | /use-cases/spcx-same-stock-lp | SPCX 同股票 LP（英文） |

## /learn/what-is-a-same-stock-lp-pool → /zh-hans/learn/what-is-a-same-stock-lp-pool

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 50 | label | What is a same-stock LP pool? | 什么是同股票 LP 池？ |
| 51 | metaTitle | What is a same-stock LP pool? Tokenized stock liquidity explained | 什么是同股票 LP 池？代币化股票流动性入门 |
| 52 | metaDescription | A same-stock LP pool pairs two issuers' tokens of one stock, like TSLA/TSLAx or SPCX/SPCXx. How it works, how LPs collect trading fees, and the risks. | 同股票 LP 池把同一股票两家发行方的代币配对，如 TSLA/TSLAx、SPCX/SPCXx。了解其运作方式、LP 如何收取交易手续费，以及相关风险。 |
| 53 | heroLabel | Learn | 教程 |
| 54 | title | What is a same-stock LP pool? | 什么是同股票 LP 池？ |
| 55 | intro | A beginner's guide to pools that pair two tokenized versions of the same stock, and how liquidity providers collect trading fees in them. | 面向新手的入门教程：介绍把同一股票的两种代币化版本配对的流动性池，以及流动性提供者如何在其中收取交易手续费。 |
| 56 | #what question | What is a same-stock LP pool? | 什么是同股票 LP 池？ |
| 57 | #what p1 | A same-stock LP pool is a liquidity pool where both tokens track the same stock but come from two different issuers, such as TSLA (Backpack Securities) and TSLAx (xStocks) on Solana. Traders swap between the two versions, each swap pays the pool fee, and liquidity providers (LPs) collect those trading fees while their range is active. | 同股票 LP 池是一种流动性池：池中两种代币追踪同一只股票，但来自两家不同的发行方，例如 Solana 上的 TSLA（Backpack Securities）和 TSLAx（xStocks）。交易者在这两个版本之间兑换，每笔兑换都支付池子手续费，流动性提供者（LP）在其价格区间有效期间收取这些交易手续费。 |
| 58 | #examples question | Which tokens get paired in same-stock pools? | 同股票池会把哪些代币配对？ |
| 59 | #examples p1 | Same-stock pools pair one issuer's token with another issuer's token for the same share. | 同股票池把一家发行方的代币，与另一家发行方代表同一股份的代币配对。 |
| 60 | #examples ul2.1 | Solana: a Backpack Securities token with the xStocks token, for example SPCX/SPCXx, TSLA/TSLAx or MSTR/MSTRx, on Raydium CLMM or Meteora DLMM. | Solana：Backpack Securities 代币与 xStocks 代币配对，例如 SPCX/SPCXx、TSLA/TSLAx 或 MSTR/MSTRx，位于 Raydium CLMM 或 Meteora DLMM。 |
| 61 | #examples ul2.2 | Robinhood Chain: a Robinhood stock token with the Ondo Global Markets token, for example NVDA/NVDAon, on Uniswap v4 pools that use a reviewed StablePairHook. | Robinhood Chain：Robinhood 股票代币与 Ondo Global Markets 代币配对，例如 NVDA/NVDAon，位于使用经过审查的 StablePairHook 的 Uniswap v4 池。 |
| 62 | #examples p3 | The live list of pools SoFinance supports is on the pools page. | SoFinance 支持的流动性池实时列表见流动性池页面。 |
| 63 | #near-one question | Why does a same-stock pool usually trade close to even? | 为什么同股票池的价格通常接近对等？ |
| 64 | #near-one p1 | A same-stock pool usually trades close to even because both tokens represent the same share, so neither should be worth much more than the other. Small premiums and discounts still appear when one version has more buyers or is easier to redeem, and those gaps are what swaps close. Some tokens use a share multiplier, so the fair pool price can sit slightly away from 1. Because the price moves in a narrow band, LPs can use tight concentrated ranges. | 同股票池的价格通常接近对等，因为两种代币代表同一股份，任何一方都不应比另一方贵很多。当某个版本买家更多或更容易赎回时，仍会出现小幅溢价和折价，而兑换正是在弥合这些差距。部分代币使用股份乘数，因此池子的合理价格可能略微偏离 1。由于价格在窄幅区间内波动，LP 可以使用较窄的集中流动性区间。 |
| 65 | #fees question | How do LPs collect trading fees in a same-stock pool? | LP 如何在同股票池中收取交易手续费？ |
| 66 | #fees p1 | LPs collect a share of every swap fee in proportion to the liquidity they have active at the current price. In concentrated-liquidity pools you choose a price range; your position collects fees only while the pool price is inside it. The fee tier (for example 0.01% or 0.05%) is set by the pool, and fees depend on volume, not on the stock going up. Fees not guaranteed. | LP 按自己在当前价格上有效的流动性比例，分得每笔兑换的手续费。在集中流动性池中，你需要选择一个价格区间；只有当池子价格位于区间内时，你的仓位才会收取手续费。费率档位（例如 0.01% 或 0.05%）由池子设定，手续费取决于交易量，而不是股价上涨。手续费不保证。 |
| 67 | #vs-normal question | How is a same-stock pool different from a stock/USDC pool? | 同股票池与股票/USDC 池有何不同？ |
| 68 | #vs-normal p1 | A same-stock pool pairs two versions of one stock, while a stock/USDC pool pairs a stock with a dollar token. In a stock/USDC pool the relative price moves every time the stock moves, so impermanent loss and out-of-range time are usually larger. In a same-stock pool the relative price usually stays in a narrow band, but your position still holds stock tokens, so its dollar value moves with the share price. | 同股票池配对的是同一股票的两个版本，而股票/USDC 池配对的是股票和美元代币。在股票/USDC 池中，股票每次波动，相对价格都会随之变化，因此无常损失（impermanent loss）和超出区间的时间通常更大。在同股票池中，相对价格通常保持在窄幅区间内，但你的仓位仍持有股票代币，因此其美元价值会随股价变动。 |
| 69 | #risk-free question | Is a same-stock LP pool risk-free? | 同股票 LP 池没有风险吗？ |
| 70 | #risk-free p1 | No, a same-stock LP position can lose money. The position's value moves with the stock price; a premium or discount between the two issuers causes impermanent loss; out of range it collects no trading fees; and token issuers can freeze Token-2022 tokens. Smart contract and network risks also apply. | 不是，同股票 LP 仓位可能亏损。仓位价值随股价变动；两家发行方之间的溢价或折价会造成无常损失；超出区间时不收取任何交易手续费；代币发行方可以冻结 Token-2022 代币。智能合约风险和网络风险同样存在。 |
| 71 | #sofinance question | What does SoFinance do for same-stock pools? | SoFinance 能为同股票池做什么？ |
| 72 | #sofinance p1 | SoFinance is a self-custodial tool that finds same-stock pools, suggests a range and opens, compounds and withdraws positions from your own wallet. SoFinance scores 4 range presets (Micro, Tight, Standard and Wide) on the last 7 days of fee data for the amount you enter and highlights the one with the highest estimated fee APR; you can pick another preset or type a custom range. There is no auto-rebalance: if the pool price leaves your range, the position collects no trading fees until the price comes back or you withdraw and open a new range. One-click compound is available for Raydium and Meteora positions on Solana; Robinhood Chain positions have no compound. SoFinance takes zero performance fee and charges 0.10% only when it swaps for you. | SoFinance 是一款自托管工具，帮你查找同股票池、建议价格区间，并从你自己的钱包开设、复投和提取仓位。SoFinance 会根据你输入的金额，用最近 7 天的手续费数据为 4 种区间预设（Micro、Tight、Standard 和 Wide）评分，并突出显示估算手续费 APR 最高的一种；你也可以选择其他预设，或输入自定义区间。SoFinance 不会自动再平衡：如果池子价格离开你的区间，仓位将不再收取任何交易手续费，直到价格回到区间内，或你提取后重新开设一个区间。Solana 上的 Raydium 和 Meteora 仓位支持一键复投（将已收取的手续费加回仓位）；Robinhood Chain 仓位不支持复投。SoFinance 收取零绩效费，仅在为你兑换时收取 0.10% 的费用。 |
| 73 | related | How to open an LP position (/learn/how-to-open-an-lp-position)<br>Impermanent loss on same-stock pools (/learn/impermanent-loss-on-same-stock-pools)<br>TSLA same-stock LP (/use-cases/tsla-same-stock-lp)<br>FAQ (/faq) | 如何开设 LP 仓位 (/learn/how-to-open-an-lp-position)<br>同股票池的无常损失 (/learn/impermanent-loss-on-same-stock-pools)<br>风险说明（英文） (/docs/risks) |

## /learn/how-to-open-an-lp-position → /zh-hans/learn/how-to-open-an-lp-position

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 74 | label | How to open an LP position | 如何开设 LP 仓位 |
| 75 | metaTitle | How to open an LP position on Raydium, Meteora or Robinhood Chain | 如何在 Raydium、Meteora 或 Robinhood Chain 上开设 LP 仓位 |
| 76 | metaDescription | Step by step: open a same-stock liquidity position with SoFinance on Raydium CLMM or Meteora DLMM (Solana) or Uniswap v4 (Robinhood Chain), from your own wallet. | 分步说明：通过 SoFinance 用自己的钱包，在 Raydium、Meteora 或 Robinhood Chain 上开设同股票流动性仓位。 |
| 77 | heroLabel | Learn | 教程 |
| 78 | title | How to open an LP position | 如何开设 LP 仓位 |
| 79 | intro | A step-by-step guide to opening a same-stock liquidity position with SoFinance, on Solana (Raydium and Meteora) and Robinhood Chain. | 分步教程：通过 SoFinance 在 Solana（Raydium 和 Meteora）与 Robinhood Chain 上开设同股票流动性仓位。 |
| 80 | #need question | What do I need before opening an LP position? | 开设 LP 仓位前需要准备什么？ |
| 81 | #need p1 | You need a browser wallet and something to deposit: on Solana a wallet such as Phantom with SOL, USDC or a stock token, and on Robinhood Chain an EVM wallet such as MetaMask with a stock token and a little ETH. Keep a little SOL or ETH for network fees on top of what you invest. Check that the token issuers offer their tokens where you live. | 你需要一个浏览器钱包和用于存入的资产：在 Solana 上，需要 Phantom 等钱包以及 SOL、USDC 或股票代币；在 Robinhood Chain 上，需要 MetaMask 等 EVM 钱包以及股票代币和少量 ETH。除了投入的资金外，请额外保留少量 SOL 或 ETH 用于支付网络费。请确认代币发行方在你所在的地区提供其代币。 |
| 82 | #solana-steps question | How do I open a position on Raydium or Meteora with SoFinance? | 如何通过 SoFinance 在 Raydium 或 Meteora 上开仓？ |
| 83 | #solana-steps p1 | On Solana, Raydium CLMM and Meteora DLMM pools use the same SoFinance steps, and your wallet signs once. | 在 Solana 上，Raydium CLMM 和 Meteora DLMM 池使用相同的 SoFinance 步骤，你的钱包只需签名一次。 |
| 84 | #solana-steps ol2.1 | Go to sofinancelab.xyz/pools and pick a same-stock pool, for example TSLAx/TSLA or SPCXx/SPCX. The Raydium or Meteora label shows which DEX the pool is on. | 前往 sofinancelab.xyz/pools，选择一个同股票池，例如 TSLAx/TSLA 或 SPCXx/SPCX。Raydium 或 Meteora 标签显示该池所在的 DEX。 |
| 85 | #solana-steps ol2.2 | Press Open position and connect your Solana wallet. | 点击 Open position，并连接你的 Solana 钱包。 |
| 86 | #solana-steps ol2.3 | Choose what to deposit (SOL, USDC or one of the pool tokens) and the amount. | 选择要存入的资产（SOL、USDC 或池中任一代币）及金额。 |
| 87 | #solana-steps ol2.4 | Review the suggested range preset (Micro, Tight, Standard or Wide), scored on the last 7 days of fee data. You can pick another preset or type a custom range. | 查看建议的区间预设（Micro、Tight、Standard 或 Wide），它基于最近 7 天的手续费数据评分。你可以选择其他预设，或输入自定义区间。 |
| 88 | #solana-steps ol2.5 | Read the preview: estimated fee APR with its 7-day window, the 0.10% fee on any swapped part, network fees, refundable account deposits, and what you will hold. | 阅读预览：估算手续费 APR 及其 7 天时间窗口、兑换部分的 0.10% 费用、网络费、可退还的账户押金，以及你将持有的资产。 |
| 89 | #solana-steps ol2.6 | Press Add liquidity and approve in your wallet. The app simulates the transaction again before sending it. | 点击 Add liquidity 并在钱包中批准。应用在发送前会再次模拟这笔交易。 |
| 90 | #solana-steps ol2.7 | Find the position under Portfolio. You can verify the transaction on Solscan. | 在 Portfolio 中找到该仓位。你可以在 Solscan 上核实这笔交易。 |
| 91 | #raydium-vs-meteora question | What is the difference between a Raydium and a Meteora position? | Raydium 仓位和 Meteora 仓位有什么区别？ |
| 92 | #raydium-vs-meteora p1 | A Raydium CLMM position is a standard Raydium position NFT with a price range set in ticks, while a Meteora DLMM position is a Meteora position account owned by your wallet, with liquidity spread over price bins. In SoFinance both open, compound and withdraw the same way. On Meteora the range presets map to the pool's bins, so two presets can merge into one. Either position can also be managed directly on its DEX without SoFinance. | Raydium CLMM 仓位是标准的 Raydium 仓位 NFT，价格区间以 tick（价格刻度）设定；Meteora DLMM 仓位则是由你的钱包拥有的 Meteora 仓位账户，流动性分布在多个 bin（价格档）上。在 SoFinance 中，两者的开仓、复投和提取方式相同。在 Meteora 上，区间预设会映射到池子的 bin，因此两个预设可能合并为一个。两种仓位也都可以不通过 SoFinance，直接在各自的 DEX 上管理。 |
| 93 | #rhc-steps question | How do I open a position on Robinhood Chain? | 如何在 Robinhood Chain 上开仓？ |
| 94 | #rhc-steps p1 | On Robinhood Chain you open a Uniswap v4 same-stock position from the same pools page with an EVM wallet. | 在 Robinhood Chain 上，你可以在同一个流动性池页面，用 EVM 钱包开设 Uniswap v4 同股票仓位。 |
| 95 | #rhc-steps ol2.1 | Pick a Robinhood Chain pool on sofinancelab.xyz/pools, for example NVDA/NVDAon. | 在 sofinancelab.xyz/pools 上选择一个 Robinhood Chain 池，例如 NVDA/NVDAon。 |
| 96 | #rhc-steps ol2.2 | Connect an EVM wallet; the app asks it to switch to or add Robinhood Chain. | 连接 EVM 钱包；应用会请求钱包切换到或添加 Robinhood Chain。 |
| 97 | #rhc-steps ol2.3 | Enter the token and amount, review the range and the simulated preview. | 输入代币和金额，查看区间和模拟预览。 |
| 98 | #rhc-steps ol2.4 | Approve in your wallet. The position is a standard Uniswap v4 position NFT. | 在钱包中批准。该仓位是标准的 Uniswap v4 仓位 NFT。 |
| 99 | #rhc-steps p3 | Robinhood Chain positions have no compound; closing returns the two pool tokens with no SoFinance fee. | Robinhood Chain 仓位不支持复投；关闭仓位会返还池中的两种代币，不收取 SoFinance 费用。 |
| 100 | #after question | What should I do after opening a position? | 开仓后应该做什么？ |
| 101 | #after p1 | After opening, check whether the price is still inside your range, because the position collects trading fees only while it is. There is no auto-rebalance: if the pool price leaves your range, the position collects no trading fees until the price comes back or you withdraw and open a new range. One-click compound is available for Raydium and Meteora positions on Solana; Robinhood Chain positions have no compound. Withdrawing as the two pool tokens costs 0 in SoFinance fees. | 开仓后，请检查价格是否仍在你的区间内，因为只有在区间内时，仓位才会收取交易手续费。SoFinance 不会自动再平衡：如果池子价格离开你的区间，仓位将不再收取任何交易手续费，直到价格回到区间内，或你提取后重新开设一个区间。Solana 上的 Raydium 和 Meteora 仓位支持一键复投（将已收取的手续费加回仓位）；Robinhood Chain 仓位不支持复投。以池中两种代币提取时，SoFinance 费用为 0。 |
| 102 | #how-much question | How much should I deposit for my first position? | 第一个仓位应该存入多少？ |
| 103 | #how-much p1 | Start with an amount you can afford to lose while you learn how ranges behave. Very small deposits in the narrowest presets can fail to settle quotes, so the app may suggest a little more. Larger deposits in the same range usually collect fees at a lower rate than the reference amount the estimate starts from. Fees not guaranteed. | 在了解区间如何运作的阶段，请从你能承受损失的金额开始。在最窄的预设中，存入金额过小可能导致报价无法结算，因此应用可能会建议你多存入一些。在同一区间内，存入金额较大时，手续费的收取比率通常低于估算所依据的参考金额对应的比率。手续费不保证。 |
| 104 | related | Open the pools page (/pools)<br>What is a same-stock LP pool? (/learn/what-is-a-same-stock-lp-pool)<br>Pricing (/fees)<br>Withdraw anytime (/docs/withdraw) | 什么是同股票 LP 池？ (/learn/what-is-a-same-stock-lp-pool)<br>风险说明（英文） (/docs/risks) |

## /learn/impermanent-loss-on-same-stock-pools → /zh-hans/learn/impermanent-loss-on-same-stock-pools

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 105 | label | Impermanent loss on same-stock pools | 同股票池的无常损失 |
| 106 | metaTitle | Impermanent loss on same-stock pools (TSLA/TSLAx, SPCX/SPCXx) | 同股票池的无常损失（TSLA/TSLAx、SPCX/SPCXx） |
| 107 | metaDescription | Impermanent loss still applies to same-stock LP pools. When it happens, how big it can get in a narrow range, an illustrated example, and how to limit it. | 同股票 LP 池同样存在无常损失。了解它何时发生、在窄区间内可能有多大、一个示意示例，以及如何控制它。 |
| 108 | heroLabel | Learn | 教程 |
| 109 | title | Impermanent loss on same-stock pools | 同股票池的无常损失 |
| 110 | intro | Same-stock pools usually trade in a narrow band, so impermanent loss tends to be small, but it is not zero. Here is when it happens and how to think about it. | 同股票池通常在窄幅区间内交易，因此无常损失往往较小，但并不为零。下面介绍它何时发生，以及如何看待它。 |
| 111 | #what question | What is impermanent loss? | 什么是无常损失？ |
| 112 | #what p1 | Impermanent loss is the gap between the value of your LP position and the value you would have had by simply holding the same tokens. It happens because, as the relative price of the two tokens moves, the pool sells the token that is getting more expensive and buys the one getting cheaper. If the price returns to where you entered, the gap closes; if you withdraw while it is open, it becomes a real loss. | 无常损失（impermanent loss）是指你的 LP 仓位价值，与单纯持有相同代币时的价值之间的差额。它的成因是：当两种代币的相对价格变动时，池子会卖出变贵的代币、买入变便宜的代币。如果价格回到你入场时的水平，差额就会消失；如果你在差额存在时提取，它就会变成实际亏损。 |
| 113 | #applies question | Does impermanent loss apply to same-stock pools? | 同股票池也有无常损失吗？ |
| 114 | #applies p1 | Yes, impermanent loss applies to same-stock pools, but usually less than in a stock/USDC pool, because the two tokens track the same share and usually trade in a narrow band. It appears whenever one issuer's token trades at a premium or discount to the other, for example TSLAx a little below TSLA. Some tokens use a share multiplier, so the fair pool price can sit slightly away from 1. | 有，同股票池同样存在无常损失，但通常小于股票/USDC 池，因为两种代币追踪同一股份，通常在窄幅区间内交易。只要一家发行方的代币相对另一家出现溢价或折价，例如 TSLAx 略低于 TSLA，就会产生无常损失。部分代币使用股份乘数，因此池子的合理价格可能略微偏离 1。 |
| 115 | #when question | What causes the price gap between two tokens of the same stock? | 同一股票的两种代币为什么会出现价差？ |
| 116 | #when p1 | The gap comes from differences between the issuers and their markets, not from the stock itself. | 价差来自发行方及其市场之间的差异，而不是股票本身。 |
| 117 | #when ul2.1 | One version has more buyers, or more liquidity on other venues. | 某个版本的买家更多，或在其他交易场所的流动性更多。 |
| 118 | #when ul2.2 | Minting and redemption are slower or harder for one issuer, so arbitrage takes longer. | 某家发行方的铸造和赎回更慢或更难，因此套利需要更长时间。 |
| 119 | #when ul2.3 | An issuer pauses, freezes or restricts its token. | 某家发行方暂停、冻结或限制其代币。 |
| 120 | #when ul2.4 | Weekends and market closures, when the underlying share does not trade and onchain prices can drift. | 周末和休市期间，标的股票不交易，链上价格可能出现偏移。 |
| 121 | #example question | How big can impermanent loss get in a narrow range? | 在窄区间内，无常损失可能有多大？ |
| 122 | #example p1 | In a narrow range, the worst case is that the price crosses your whole range and your position ends up entirely in the cheaper token. Illustration, not a prediction: with a Wide range of about ±1% opened at the current pool price, if TSLAx falls 1% below that price and stays there, the position holds only TSLAx and is worth about 0.25% less than holding the original mix. A narrower range reaches that point after a smaller move. | 在窄区间内，最坏的情况是价格穿过你的整个区间，你的仓位最终全部变成较便宜的那种代币。仅为示意，非价格预测：以当前池子价格开设约 ±1% 的 Wide 区间，如果 TSLAx 跌至比该价格低 1% 并维持在那里，仓位将只持有 TSLAx，价值比持有原始组合低约 0.25%。区间越窄，越小的价格变动就会到达这一点。 |
| 123 | #fees-offset question | Can trading fees make up for impermanent loss? | 交易手续费能弥补无常损失吗？ |
| 124 | #fees-offset p1 | Trading fees can offset some or all of impermanent loss, but not always. Fees depend on volume and on how long your range stays active; impermanent loss depends on the price path. The fee APR estimates in SoFinance ignore impermanent loss, so compare both. Fees not guaranteed. | 交易手续费可以抵消部分或全部无常损失，但并非总能做到。手续费取决于交易量，以及你的区间保持有效的时间；无常损失取决于价格路径。SoFinance 中的手续费 APR 估算没有计入无常损失，因此请将两者一起比较。手续费不保证。 |
| 125 | #limit question | How can I limit impermanent loss on a same-stock pool? | 如何控制同股票池的无常损失？ |
| 126 | #limit p1 | You can limit impermanent loss by choosing a range that fits how far the pair usually moves, watching for issuer events, and sizing the position so you can wait out a temporary gap. | 你可以通过以下方式控制无常损失：选择与该交易对通常波动幅度相符的区间，留意发行方事件，并控制仓位规模，让自己能够等待暂时的价差消失。 |
| 127 | #limit ul2.1 | Wider presets leave range less often and lose less per move; narrower ones collect more per dollar while in range. | 较宽的预设离开区间的次数更少，每次价格变动造成的损失也更小；较窄的预设在区间内时，每一美元收取的手续费更多。 |
| 128 | #limit ul2.2 | SoFinance's suggested preset is scored on 7 days of fee data; it does not move later, so check the position yourself. | SoFinance 建议的预设基于 7 天的手续费数据评分；之后不会自动调整，因此请自行检查仓位。 |
| 129 | #limit ul2.3 | Withdrawing as the two pool tokens costs 0 in SoFinance fees, so you are not forced to sell into the gap. | 以池中两种代币提取时，SoFinance 费用为 0，因此你不必在价差中被迫卖出。 |
| 130 | related | Risks (/docs/risks)<br>How fee APR is estimated (/docs/fee-apr)<br>What is a same-stock LP pool? (/learn/what-is-a-same-stock-lp-pool)<br>SPCX same-stock LP (/use-cases/spcx-same-stock-lp) | 风险说明（英文） (/docs/risks)<br>什么是同股票 LP 池？ (/learn/what-is-a-same-stock-lp-pool) |

## /blog/lp-position-out-of-range → /zh-hans/blog/lp-position-out-of-range

| # | Where | English (source) | 简体中文 |
|---|---|---|---|
| 131 | title | LP position out of range on Raydium or Meteora? What it means and what you can do | Raydium 或 Meteora 上的 LP 仓位超出区间？含义与应对方法 |
| 132 | description | Why a concentrated liquidity position goes out of range on Raydium CLMM or Meteora DLMM, what happens to your tokens and trading fees, and the options you have, with same-stock pools like TSLA/TSLAx as the example. | 集中流动性仓位为何会在 Raydium CLMM 或 Meteora DLMM 上超出区间、代币与手续费会怎样、你有哪些选择，以 TSLA/TSLAx 为例。 |
| 133 | hero alt | Diagram of a concentrated liquidity range showing the in-range zone where a position collects trading fees and the out-of-range zones where it holds one token and collects nothing | 集中流动性区间示意图：仓位在区间内收取交易手续费；在区间外只持有一种代币，不收取任何手续费 |
| 134 | faq 1 question (frontmatter) | What does out of range mean for an LP position? | LP 仓位超出区间是什么意思？ |
| 135 | faq 1 answer (frontmatter) | It means the pool's current price has moved outside the lower and upper price you chose. On Raydium CLMM the current tick is outside your ticks; on Meteora DLMM the active bin is outside your bins. Your position is still open, but none of its liquidity is being used by swaps. | 这意味着池子的当前价格已经移出你所选的价格下限和上限。在 Raydium CLMM 上，当前 tick 位于你的 tick 之外；在 Meteora DLMM 上，活跃 bin 位于你的 bin 之外。你的仓位仍然开着，但其中的流动性都没有被兑换使用。 |
| 136 | faq 2 question (frontmatter) | Do I still collect trading fees when my position is out of range? | 仓位超出区间时，我还能收取交易手续费吗？ |
| 137 | faq 2 answer (frontmatter) | No. A concentrated liquidity position collects trading fees only while the price is inside its range. Fees it collected before it went out of range stay in the position until you claim them or close it. | 不能。集中流动性仓位只有在价格位于其区间内时才会收取交易手续费。在超出区间之前已收取的手续费会留在仓位中，直到你领取或关闭仓位。 |
| 138 | faq 3 question (frontmatter) | What happens to my tokens when the price leaves my range? | 价格离开我的区间后，我的代币会怎样？ |
| 139 | faq 3 answer (frontmatter) | The position ends up holding only one of the two tokens. If the price moved above your range you hold all of one side; if it moved below, all of the other. The amounts stay fixed until the price comes back into range. | 仓位最终只持有两种代币中的一种。如果价格移到区间上方，你持有的全是其中一边；如果移到下方，则全是另一边。在价格回到区间内之前，这些数量保持不变。 |
| 140 | faq 4 question (frontmatter) | Will my position come back into range by itself? | 我的仓位会自己回到区间内吗？ |
| 141 | faq 4 answer (frontmatter) | It can, if the pool price moves back inside your range. Nothing moves the range for you on Raydium CLMM, on Meteora DLMM by default, or in SoFinance. Whether price comes back is not something anyone can promise. | 有可能，前提是池子价格回到你的区间内。无论在 Raydium CLMM、默认设置下的 Meteora DLMM，还是在 SoFinance 中，都不会有任何东西替你移动区间。价格是否会回来，没有人能够承诺。 |
| 142 | faq 5 question (frontmatter) | Should I close an out-of-range position and open a new one? | 我应该关闭超出区间的仓位并重新开仓吗？ |
| 143 | faq 5 answer (frontmatter) | It depends on how far the price moved, how long you are willing to wait, and the costs of closing and reopening (network fees, rent, and any swaps). Closing locks in the token mix you hold at that moment. There is no single right answer. | 这取决于价格移动了多远、你愿意等待多久，以及关闭和重新开仓的成本（网络费、账户租金和任何兑换）。关闭仓位会锁定你当时持有的代币组合。没有唯一正确的答案。 |
| 144 | faq 6 question (frontmatter) | How often do same-stock pools go out of range? | 同股票池多久会超出区间一次？ |
| 145 | faq 6 answer (frontmatter) | We do not have a measured frequency to quote. Two tokens tracking the same share can have a steadier ratio than a stock priced in USDC, but the selected range and issuer pricing determine whether a position stays active. Very tight ranges can still go out of range during weekend gaps, issuer premiums or discounts, or around corporate actions. | 我们没有可以引用的实测频率。追踪同一股份的两种代币，其比值可能比以 USDC 计价的股票更稳定，但仓位能否保持有效，取决于所选区间和发行方定价。在周末价差、发行方溢价或折价期间，或在公司行动前后，非常窄的区间仍然可能超出区间。 |
| 146 | faq 7 question (frontmatter) | Does a wider range help? | 更宽的区间有帮助吗？ |
| 147 | faq 7 answer (frontmatter) | A wider range stays in range through bigger moves, but the same deposit is spread thinner, so it collects a smaller share of fees while in range. A narrower range collects a larger share and leaves range sooner. | 更宽的区间在较大的价格变动中也能保持在区间内，但同样的存入资金被摊得更薄，因此在区间内时收取的手续费份额更小。更窄的区间收取的份额更大，也会更快离开区间。 |
| 148 | faq 8 question (frontmatter) | Can I collect the fees from an out-of-range position? | 我能领取超出区间仓位的手续费吗？ |
| 149 | faq 8 answer (frontmatter) | Yes. On Raydium you can collect fees without closing the position, and on Meteora pending fees can be claimed. In SoFinance, withdrawing or closing the position also returns the fees it collected. | 可以。在 Raydium 上，你可以在不关闭仓位的情况下领取手续费；在 Meteora 上，可以领取待领取的手续费。在 SoFinance 中，提取或关闭仓位时也会一并返还仓位已收取的手续费。 |
| 150 | body 1 | A concentrated liquidity position works only inside the price range you choose. When the pool price leaves that range, the position is "out of range": it keeps your tokens, but it stops collecting trading fees. This is the single most common surprise for new liquidity providers on Raydium CLMM and Meteora DLMM, and it applies to same-stock pools such as TSLA/TSLAx too. | 集中流动性仓位只在你选择的价格区间内运作。当池子价格离开这个区间，仓位就处于“超出区间”状态：它仍保管着你的代币，但不再收取交易手续费。这是 Raydium CLMM 和 Meteora DLMM 新手流动性提供者（LP）最常遇到的意外，同样适用于 TSLA/TSLAx 等同股票池（同一股票、不同发行方的两种代币）。 |
| 151 | body 2 | This post explains what happens, why, and what your options are. We checked the venue docs on 21 November 2026 (UTC). | 本文说明会发生什么、为什么发生，以及你有哪些选择。我们于 2026年11月21日（UTC）核对了各交易场所的文档。 |
| 152 | body 3 | **Disclosure:** we build SoFinance, a self-custodial tool for same-stock pools on Raydium CLMM, Meteora DLMM and Uniswap v4 on Robinhood Chain. SoFinance does not move your range for you, so everything below applies to positions opened with SoFinance as well. | **披露**：我们开发 SoFinance，这是一款面向 Raydium CLMM、Meteora DLMM 和 Robinhood Chain 上 Uniswap v4 同股票池的自托管工具。SoFinance 不会替你移动区间，因此下文同样适用于通过 SoFinance 开设的仓位。 |
| 153 | body 4 | ## What "out of range" means | ## “超出区间”是什么意思 |
| 154 | body 5 | When you open a concentrated liquidity position, you pick a lower and an upper price. Your liquidity is only used by swaps at prices between those two edges. | 开设集中流动性仓位时，你会选择一个价格下限和一个价格上限。只有当价格位于这两个边界之间时，你的流动性才会被兑换使用。 |
| 155 | body 6 | - **Raydium CLMM** divides the price line into ticks. If the pool's current tick is outside your position's ticks, Raydium's docs say the position "stops accruing fees until the price returns to its range." | - **Raydium CLMM** 把价格轴划分为 tick（价格刻度）。如果池子的当前 tick 位于你仓位的 tick 之外，Raydium 的文档写道，仓位会“停止累积手续费，直到价格回到其区间”。 |
| 156 | body 7 | - **Meteora DLMM** divides the price line into bins. Meteora's docs say that when the price moves outside your range, "the position remains open, but that position is no longer contributing active liquidity until price returns or you rebalance." | - **Meteora DLMM** 把价格轴划分为 bin（价格档）。Meteora 的文档写道，当价格移出你的区间时，“仓位仍然开着，但在价格回来或你再平衡之前，该仓位不再提供有效流动性”。 |
| 157 | body 8 | So "out of range" is not an error and not a closed position. It is a position whose liquidity is parked outside the price where trading is happening. | 因此，“超出区间”既不是错误，也不是仓位已关闭。它是一个流动性停放在当前成交价格之外的仓位。 |
| 158 | body 9 | ## What happens to your tokens | ## 你的代币会怎样 |
| 159 | body 10 | Inside the range, every swap through your liquidity shifts the mix of the two tokens you hold. As the price rises toward the top of your range, the position sells one token for the other. When the price crosses the edge, the conversion is complete: | 在区间内，每一笔经过你流动性的兑换，都会改变你所持两种代币的比例。当价格朝区间上沿上升时，仓位会把一种代币卖出、换成另一种。当价格越过边界，这一转换就完成了： |
| 160 | body 11 | - Price above your range: you hold 100% of one token. | - 价格高于你的区间：你持有 100% 的其中一种代币。 |
| 161 | body 12 | - Price below your range: you hold 100% of the other token. | - 价格低于你的区间：你持有 100% 的另一种代币。 |
| 162 | body 13 | The amounts then stay fixed. No more swaps touch your position until the price comes back inside the range. | 之后这些数量保持不变。在价格回到区间内之前，不会再有兑换触及你的仓位。 |
| 163 | body 14 | For a same-stock pool like TSLA/TSLAx, both tokens track Tesla, so holding "all of one side" still means holding Tesla exposure. The dollar value of the position still moves with the share price. What changed is which issuer's token you hold. | 对于 TSLA/TSLAx 这样的同股票池，两种代币都追踪 Tesla，因此持有“全部是其中一边”仍然意味着持有 Tesla 敞口。仓位的美元价值仍会随股价变动。变化的只是你持有的是哪家发行方的代币。 |
| 164 | body 15 | ## What happens to your trading fees | ## 你的交易手续费会怎样 |
| 165 | body 16 | Fees are only shared among liquidity that is active at the current price. While you are out of range, your share is zero. | 手续费只在当前价格上有效的流动性之间分配。超出区间期间，你的份额为零。 |
| 166 | body 17 | Fees you collected before the price left your range are not lost. On Raydium CLMM they stay owed to the position until you collect them or close it. On Meteora DLMM the position tracks pending fees for both tokens until you claim them. Neither venue compounds them into the position for you. | 价格离开区间之前已收取的手续费不会丢失。在 Raydium CLMM 上，这些手续费会一直记在仓位名下，直到你领取或关闭仓位。在 Meteora DLMM 上，仓位会记录两种代币的待领取手续费，直到你领取。两个交易场所都不会替你把手续费复投到仓位中。 |
| 167 | body 18 | ## Why same-stock pools go out of range less often, but still do | ## 为什么同股票池超出区间的次数更少，但仍会发生 |
| 168 | body 19 | In a stock/USDC pool, the pool price is the stock price in dollars. If Tesla moves 5% in a day, the pool price moves 5%, and a ±2% range is out. | 在股票/USDC 池中，池子价格就是以美元计的股价。如果 Tesla 一天波动 5%，池子价格也会波动 5%，±2% 的区间就会超出。 |
| 169 | body 20 | In a same-stock pool, the pool price is one Tesla token priced in another Tesla token. Both track the same share, so the relative price usually stays in a narrow band near the fair ratio. That is why same-stock pools can use much tighter ranges. | 在同股票池中，池子价格是一种 Tesla 代币以另一种 Tesla 代币计的价格。两者追踪同一股份，因此相对价格通常保持在合理比值附近的窄幅区间内。这就是同股票池可以使用窄得多的区间的原因。 |
| 170 | body 21 | Tight ranges still leave range. Common reasons: | 窄区间仍然会离开区间。常见原因： |
| 171 | body 22 | - **Issuer premium or discount.** One issuer's token can trade a little above or below the other when demand, mint and redemption access, or market-maker coverage differ. | - **发行方溢价或折价**。当需求、铸造与赎回渠道或做市覆盖不同时，一家发行方的代币可能略高于或略低于另一家。 |
| 172 | body 23 | - **Weekends and market closures.** The underlying stock market is closed, but tokens trade on-chain. Spreads can widen until the market reopens. | - **周末与休市**。标的股票市场休市，但代币仍在链上交易。在市场重新开盘前，价差可能扩大。 |
| 173 | body 24 | - **Corporate actions.** xStocks use a multiplier for dividends and splits, so the fair ratio between the two tokens can shift. See [our multiplier explainer](/blog/xstocks-multiplier-explained). | - **公司行动**。xStocks 对股息和拆股使用乘数，因此两种代币之间的合理比值可能发生变化。参见[我们的乘数说明（英文）](/blog/xstocks-multiplier-explained)。 |
| 174 | body 25 | ## Your options when a position is out of range | ## 仓位超出区间时你的选择 |
| 175 | body 26 | There is no single right answer. Here are the choices and what each one costs. | 没有唯一正确的答案。以下是各个选择及其成本。 |
| 176 | body 27 | ### 1. Wait | ### 1. 等待 |
| 177 | body 28 | The position stays open and costs nothing extra while it waits. If the pool price comes back inside your range, it starts collecting trading fees again. The cost is time with no fees, and there is no promise the price returns. | 仓位保持开着，等待期间不产生额外成本。如果池子价格回到你的区间内，它会重新开始收取交易手续费。代价是一段没有手续费的时间，而且无法承诺价格会回来。 |
| 178 | body 29 | ### 2. Collect the fees you already have | ### 2. 领取已有的手续费 |
| 179 | body 30 | You can take the fees the position collected so far without closing it. On Raydium this is the "Collect fees" action; on Meteora you claim pending fees. Each claim is a transaction with a network fee, so small amounts may not be worth claiming yet. | 你可以在不关闭仓位的情况下，领取仓位迄今收取的手续费。在 Raydium 上，这是“Collect fees”操作；在 Meteora 上，你可以领取待领取的手续费。每次领取都是一笔需要支付网络费的交易，因此金额较小时可能还不值得领取。 |
| 180 | body 31 | ### 3. Close and open a new range | ### 3. 关闭并开设新区间 |
| 181 | body 32 | You withdraw the tokens (all one side, plus any fees) and open a new position around the current price. This locks in the token mix you hold now. You also pay network fees, may pay rent for a new position account (most of it comes back when you close), and if you need the other token you pay swap costs. In SoFinance, opening a new position from one token swaps part of it for you, and the 0.10% protocol fee applies only to the part that is swapped. See [Pricing](/fees). | 你提取代币（全部是其中一边，外加任何手续费），并围绕当前价格开设一个新仓位。这会锁定你现在持有的代币组合。你还需要支付网络费，可能需要为新的仓位账户支付账户租金（关闭时大部分会退回），如果需要另一种代币，还要支付兑换成本。在 SoFinance 中，用一种代币开设新仓位时，会替你兑换其中一部分，0.10% 的协议费只对被兑换的部分收取。参见[定价（英文）](/fees)。 |
| 182 | body 33 | ### 4. Widen the range next time | ### 4. 下次使用更宽的区间 |
| 183 | body 34 | A wider range stays in range through bigger moves but collects a smaller share of fees per dollar while in range. On Solana, SoFinance scores four range presets (Micro, Tight, Standard and Wide) on the last 7 days of fee data for the amount you enter, and highlights the one with the highest estimated fee APR. You can pick a wider preset if you would rather leave range less often. That estimate is from a 7-day window and assumes recent volume continues. Not a prediction. Fees not guaranteed. See [how estimates work](/docs/fee-apr). | 更宽的区间在较大的价格变动中也能保持在区间内，但在区间内时，每一美元收取的手续费份额更小。在 Solana 上，SoFinance 会根据你输入的金额，用最近 7 天的手续费数据为四种区间预设（Micro、Tight、Standard 和 Wide）评分，并突出显示估算手续费 APR 最高的一种。如果你希望更少离开区间，可以选择更宽的预设。该估算来自 7 天的时间窗口，并假设近期交易量持续。非价格预测。手续费不保证。参见[估算的计算方式（英文）](/docs/fee-apr)。 |
| 184 | body 35 | ## How to check whether you are in range | ## 如何检查仓位是否在区间内 |
| 185 | body 36 | - On **SoFinance**, open [Portfolio](/app/portfolio). Each position shows whether it is in range. | - 在 **SoFinance** 上，打开 [Portfolio（英文）](/app/portfolio)。每个仓位都会显示是否在区间内。 |
| 186 | body 37 | - On **Raydium**, open your position from the portfolio page and compare the current price with your min and max price. | - 在 **Raydium** 上，从 portfolio 页面打开你的仓位，比较当前价格与你的最低价和最高价。 |
| 187 | body 38 | - On **Meteora**, the position list shows your bin range against the active bin. | - 在 **Meteora** 上，仓位列表会显示你的 bin 区间与活跃 bin 的对比。 |
| 188 | body 39 | If you are new to ranges, read [How to open an LP position](/learn/how-to-open-an-lp-position) first, then pick a pool from the [pools page](/pools), for example [TSLAx / TSLA on Meteora DLMM](/pools/tsla-tslax-meteora) or [SPCXx / SPCX on Raydium CLMM](/pools/spcx-spcxx-raydium-1bps). | 如果你刚接触价格区间，请先阅读[如何开设 LP 仓位](/zh-hans/learn/how-to-open-an-lp-position)，然后在[流动性池页面（英文）](/pools)选择一个池子，例如 [Meteora DLMM 上的 TSLAx / TSLA（英文）](/pools/tsla-tslax-meteora) 或 [Raydium CLMM 上的 SPCXx / SPCX（英文）](/pools/spcx-spcxx-raydium-1bps)。 |
| 189 | body 40 | ## FAQ | ## 常见问题 |
| 190 | body 41 | ### What does out of range mean for an LP position? | ### LP 仓位超出区间是什么意思？ |
| 191 | body 42 | It means the pool's current price has moved outside the lower and upper price you chose. On Raydium CLMM the current tick is outside your ticks; on Meteora DLMM the active bin is outside your bins. Your position is still open, but none of its liquidity is being used by swaps. | 这意味着池子的当前价格已经移出你所选的价格下限和上限。在 Raydium CLMM 上，当前 tick 位于你的 tick 之外；在 Meteora DLMM 上，活跃 bin 位于你的 bin 之外。你的仓位仍然开着，但其中的流动性都没有被兑换使用。 |
| 192 | body 43 | ### Do I still collect trading fees when my position is out of range? | ### 仓位超出区间时，我还能收取交易手续费吗？ |
| 193 | body 44 | No. A concentrated liquidity position collects trading fees only while the price is inside its range. Fees it collected before it went out of range stay in the position until you claim them or close it. | 不能。集中流动性仓位只有在价格位于其区间内时才会收取交易手续费。在超出区间之前已收取的手续费会留在仓位中，直到你领取或关闭仓位。 |
| 194 | body 45 | ### What happens to my tokens when the price leaves my range? | ### 价格离开我的区间后，我的代币会怎样？ |
| 195 | body 46 | The position ends up holding only one of the two tokens. If the price moved above your range you hold all of one side; if it moved below, all of the other. The amounts stay fixed until the price comes back into range. | 仓位最终只持有两种代币中的一种。如果价格移到区间上方，你持有的全是其中一边；如果移到下方，则全是另一边。在价格回到区间内之前，这些数量保持不变。 |
| 196 | body 47 | ### Will my position come back into range by itself? | ### 我的仓位会自己回到区间内吗？ |
| 197 | body 48 | It can, if the pool price moves back inside your range. Nothing moves the range for you on Raydium CLMM, on Meteora DLMM by default, or in SoFinance. Whether price comes back is not something anyone can promise. | 有可能，前提是池子价格回到你的区间内。无论在 Raydium CLMM、默认设置下的 Meteora DLMM，还是在 SoFinance 中，都不会有任何东西替你移动区间。价格是否会回来，没有人能够承诺。 |
| 198 | body 49 | ### Should I close an out-of-range position and open a new one? | ### 我应该关闭超出区间的仓位并重新开仓吗？ |
| 199 | body 50 | It depends on how far the price moved, how long you are willing to wait, and the costs of closing and reopening (network fees, rent, and any swaps). Closing locks in the token mix you hold at that moment. There is no single right answer. | 这取决于价格移动了多远、你愿意等待多久，以及关闭和重新开仓的成本（网络费、账户租金和任何兑换）。关闭仓位会锁定你当时持有的代币组合。没有唯一正确的答案。 |
| 200 | body 51 | ### How often do same-stock pools go out of range? | ### 同股票池多久会超出区间一次？ |
| 201 | body 52 | We do not have a measured frequency to quote. Two tokens tracking the same share can have a steadier ratio than a stock priced in USDC, but the selected range and issuer pricing determine whether a position stays active. Very tight ranges can still go out of range during weekend gaps, issuer premiums or discounts, or around corporate actions. | 我们没有可以引用的实测频率。追踪同一股份的两种代币，其比值可能比以 USDC 计价的股票更稳定，但仓位能否保持有效，取决于所选区间和发行方定价。在周末价差、发行方溢价或折价期间，或在公司行动前后，非常窄的区间仍然可能超出区间。 |
| 202 | body 53 | ### Does a wider range help? | ### 更宽的区间有帮助吗？ |
| 203 | body 54 | A wider range stays in range through bigger moves, but the same deposit is spread thinner, so it collects a smaller share of fees while in range. A narrower range collects a larger share and leaves range sooner. | 更宽的区间在较大的价格变动中也能保持在区间内，但同样的存入资金被摊得更薄，因此在区间内时收取的手续费份额更小。更窄的区间收取的份额更大，也会更快离开区间。 |
| 204 | body 55 | ### Can I collect the fees from an out-of-range position? | ### 我能领取超出区间仓位的手续费吗？ |
| 205 | body 56 | Yes. On Raydium you can collect fees without closing the position, and on Meteora pending fees can be claimed. In SoFinance, withdrawing or closing the position also returns the fees it collected. | 可以。在 Raydium 上，你可以在不关闭仓位的情况下领取手续费；在 Meteora 上，可以领取待领取的手续费。在 SoFinance 中，提取或关闭仓位时也会一并返还仓位已收取的手续费。 |
| 206 | body 57 | ## Sources | ## 资料来源 |
| 207 | body 58 | - Raydium docs, [CLMM fees and rewards](https://docs.raydium.io/products/clmm/fees) and [Add or remove liquidity](https://docs.raydium.io/user-flows/add-remove-liquidity) | - Raydium 文档：[CLMM fees and rewards](https://docs.raydium.io/products/clmm/fees) 和 [Add or remove liquidity](https://docs.raydium.io/user-flows/add-remove-liquidity) |
| 208 | body 59 | - Meteora docs, [DLMM Dynamic Positions](https://docs.meteora.ag/core-products/dlmm/dynamic-positions) | - Meteora 文档：[DLMM Dynamic Positions](https://docs.meteora.ag/core-products/dlmm/dynamic-positions) |
| 209 | body 60 | - xStocks docs, [Dividends and Stock Splits](https://docs.xstocks.fi/docs/dividends-and-stock-splits) | - xStocks 文档：[Dividends and Stock Splits](https://docs.xstocks.fi/docs/dividends-and-stock-splits) |
| 210 | body 61 | - SoFinance, [Fee APR](/docs/fee-apr), [Risks](/docs/risks) and [Withdraw anytime](/docs/withdraw) | - SoFinance：[Fee APR](/docs/fee-apr)、[Risks](/docs/risks) 和 [Withdraw anytime](/docs/withdraw)（均为英文） |
| 211 | body 62 | --- | --- |
| 212 | body 63 | *Docs checked on 21 November 2026 (UTC). Liquidity providing can lose money. Not financial advice. Fees not guaranteed.* | *文档核对于 2026年11月21日（UTC）。提供流动性可能亏损。不构成财务建议。手续费不保证。* |

# zh-Hans glossary (Simplified, mainland standard)

Single source for every zh-hans string (catalogs, content, metadata, JSON-LD). Moved from sofi-specs/zh-hans-core-tutorials.md §4.2–4.3. The machine-checked rules (banned words, Traditional characters, Taiwan terms, no locale-formatted numbers) live in `lint/copy-rules.ts`; this file is the human reference. Changes go through PM review.

## Terms

| English | zh-Hans | Note |
|---|---|---|
| liquidity pool | 流动性池 | |
| LP / liquidity provider | 流动性提供者（LP） | |
| LP position | 流动性仓位 / LP 仓位 | |
| same-stock (LP) pool | 同股票池 | First use: 同股票池（同一股票、不同发行方的两种代币） |
| tokenized stock | 代币化股票 | Not 股票代币化资产 |
| issuer | 发行方 | |
| concentrated liquidity | 集中流动性 | |
| price range / range | 价格区间 / 区间 | |
| in range / out of range | 在区间内 / 超出区间 | |
| range preset (Micro/Tight/Standard/Wide) | 区间预设（Micro / Tight / Standard / Wide） | Keep the English preset names to match the UI |
| rebalance / auto-rebalance | 再平衡 / 自动再平衡 | "SoFinance 不会自动再平衡" |
| impermanent loss | 无常损失 | |
| trading fees / swap fee | 交易手续费 | |
| collect trading fees | 收取交易手续费 | Required phrase |
| claim fees | 领取手续费 | |
| fee tier | 费率档位 | |
| SoFinance protocol fee (0.10%) | SoFinance 协议费 | Always: 仅在为你兑换时收取 |
| DEX protocol fee / protocol share (e.g. Meteora `protocol_fees`) | DEX 协议分成 | Keep separate from SoFinance 协议费 |
| performance fee / zero performance fee | 绩效费 / 零绩效费 | Never 零费用 / 免费 |
| network fee / priority fee | 网络费 / 优先费 | |
| rent (Solana) | 账户租金 | |
| compound | 复投（将已收取的手续费加回仓位） | Not 复利收益 |
| withdraw / close position | 提取 / 关闭仓位 | |
| swap | 兑换 | |
| slippage | 滑点 | |
| self-custodial / wallet / sign | 自托管 / 钱包 / 签名 | |
| fee APR (estimate) | 手续费 APR（估算） | Never 年化收益 |
| tick / bin | tick（价格刻度）/ bin（价格档） | |
| position NFT | 仓位 NFT | |
| premium / discount | 溢价 / 折价 | |
| multiplier | 乘数 | |
| freeze (Token-2022) | 冻结 | |
| Fees not guaranteed | 手续费不保证 | The only allowed 保证 |
| Not a prediction | 非价格预测 | |
| Not investment advice | 不构成投资建议 | |

## Mainland vocabulary (do / don't)

| Use | Not |
|---|---|
| 网络 | 網路 / 网路 |
| 信息 | 资讯 |
| 数据 | 资料 |
| 默认 | 预设 |
| 账户 / 账号 | 帐户 |
| 程序 | 程式 |
| 支持 | 支援 |
| 通过 | 透过 |
| 质量 | 品质 |
| 链接 | 连结 |
| 交易量 | 成交量 |
| 视频 | 影片 |

## Rules

- "collect trading fees" = 收取交易手续费. Banned: 赚 / 赚钱 / 收益 / 收益率 / 被动收入 / 躺赚 / 稳赚 / 保本 / 保证 (except 手续费不保证) / 年化收益 / 零费用 / 免费 / 免手续费 / 海外 / 境外 / yield / earn / APY / guaranteed.
- Numbers, USD, percentages and token amounts are always en-US and come in through placeholders; never write a fee number by hand.
- Educational pages add nothing the English page doesn't have: no new CTAs, claims, numbers or examples.
- No zh-TW / zh-Hant, no Taiwan references, no Traditional characters.

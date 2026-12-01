# zh-hans C1 review evidence (PR #567)

Local production build (`next build --webpack`, `next start`) of exactly `4950145ad15caa3d39a319b57a4988ebdfbe19a5`, from a clean worktree. Pages: `/zh-hans/pools`. Viewports 1280×900 and 375×812.

| Screenshot | Width | What it shows |
|---|---|---|
| [zh-rhc-open-retry-leftover-1280.png](zh-rhc-open-retry-leftover-1280.png) | 1280 | Robinhood Chain open dialog (NVDA/NVDAon), preview in the re-quote state: `价格刚变动，已重新报价，请再确认一次` and `约 2.5% 无法放进区间，会在同一笔交易退回你的钱包`. Simplified only, no English line. The APR label `估算手续费 APR · 不是预测` is also visible. |
| [zh-rhc-open-retry-leftover-375.png](zh-rhc-open-retry-leftover-375.png) | 375 | Same, mobile. |
| [zh-calc-hsol-not-a-prediction-1280.png](zh-calc-hsol-not-a-prediction-1280.png) | 1280 | Calculator (SOL/hSOL), footnote ends `未计网络费。不是预测。` |
| [zh-calc-hsol-not-a-prediction-375.png](zh-calc-hsol-not-a-prediction-375.png) | 375 | Same, mobile, footnote scrolled into view. |

How the Robinhood Chain state was made (test state, no wallet, no transaction):
- The browser had a mock EIP-1193 provider ("Mock wallet (screenshot)", address `0x…dEaD1`). It answers connect, chain id and zero balances, and refuses every signing or sending method.
- The local Playwright browser had the wallet Terms step pre-marked in its own localStorage, so the dialog opens without the gate. Terms code was not changed.
- `POST /api/rhc-univ4-open` (`prepare`) was answered in the browser with a fixed `confirm_again` result. Its notes are the engine's zh-Hant strings (`open-constants.ts`, leftover 2.5%), so the page's own zh-Hans mapping is what you see. Nothing reached the server's open route or the chain.
- Page check at both widths: neither line has Traditional characters (`價剛變報請確認約無進區間會筆錢`) or English words. The calculator text has no `非价格预测`.

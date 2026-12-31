import { localizedPath } from "@/i18n/routing";
import { articleCanonicalPath, listBlogArticles, ZH_HANS_BLOG_DIR } from "@/lib/blog";
import { ZH_HANS_GUIDES, ZH_HANS_LEARN_INDEX } from "@/lib/guides-zh-hans";
import { getT } from "@/i18n/server";
import { DOCS_PAGES } from "@/lib/docs-nav";
import { ZH_HANS_DOCS_PAGES } from "@/lib/docs-nav-zh-hans";
import { ZH_HANS_FAQ_COMPOUND_REBALANCE, ZH_HANS_FAQ_PAGE } from "@/lib/faq-zh-hans";
import { homepageCopy } from "@/lib/homepage-copy";
import { poolsCopy } from "@/lib/pools-copy";
import { FAQ_COMPOUND_REBALANCE, FAQ_RISK_LINE } from "@/lib/faq";
import { GUIDE_PAGES, guideAnswerText } from "@/lib/guides";
import { APP_ROUTES, CANONICAL_SITE_URL, FAQ_ROUTE, GUIDE_ROUTES } from "@/lib/public-urls";
import { SOCIAL_LINKS } from "@/lib/social-links";

const url = (path: string) => (path === "/" ? CANONICAL_SITE_URL : `${CANONICAL_SITE_URL}${path}`);

/** When the pool lists below were last checked against the live pools page (saved snapshot of 14 Nov 2026). */
const LLMS_POOLS_AS_OF = "14 November 2026";

/** Same-stock Solana pools on Raydium CLMM on the live pools page when this file was last reviewed (20 pools). */
const SOLANA_RAYDIUM_POOLS = [
  "SPCX / SPCXx (SpaceX), two fee tiers",
  "MSTR / MSTRx (Strategy)",
  "NVDA / NVDAx (Nvidia)",
  "GOOGL / GOOGLx (Alphabet)",
  "AAPL / AAPLx (Apple)",
  "TSLA / TSLAx (Tesla)",
  "META / METAx (Meta), two fee tiers",
  "AMZN / AMZNx (Amazon)",
  "INTC / INTCx (Intel), two fee tiers",
  "AMD / AMDx (AMD)",
  "AVGO / AVGOx (Broadcom)",
  "SNDK / SNDKx (SanDisk)",
  "SKHY / SKHYx (SK hynix)",
  "HOOD / HOODx (Robinhood)",
  "SPY / SPYx (S&P 500 ETF)",
  "TTWO / TTWOx (Take-Two Interactive)",
  "USDC / USDT (stablecoin pool)",
];

/** Same-stock Solana pools on Meteora DLMM on the live pools page when this file was last reviewed. */
const SOLANA_METEORA_POOLS = [
  "SPCX / SPCXx (SpaceX)",
  "TSLA / TSLAx (Tesla)",
];

/** Robinhood Chain: the reviewed Uniswap v4 StablePairHook allowlist (Robinhood token / Ondo Global Markets token). */
const ROBINHOOD_CHAIN_POOLS = [
  "SPCX / SPCXon (SpaceX)",
  "NVDA / NVDAon (Nvidia)",
  "SPY / SPYon (S&P 500 ETF)",
  "META / METAon (Meta)",
  "GOOGL / GOOGLon (Alphabet)",
  "AAPL / AAPLon (Apple)",
  "MSTR / MSTRon (Strategy)",
  "CRCL / CRCLon (Circle)",
  "TSLA / TSLAon (Tesla)",
  "QQQ / QQQon (Nasdaq-100 ETF)",
  "GME / GMEon (GameStop)",
];

/** Public pool pages listed on sofinancelab.xyz/pools and /api/pools on 31 December 2026. */
const LLMS_POOL_PAGES_AS_OF = "31 December 2026";
const PUBLIC_POOL_PAGES = [
  ["aapl-aaplon", "AAPL / AAPLon on Uniswap v4"],
  ["aapl-aaplx", "AAPL / AAPLx on Raydium CLMM"],
  ["amd-amdx", "AMD / AMDx on Raydium CLMM"],
  ["amzn-amznx", "AMZN / AMZNx on Raydium CLMM"],
  ["ant-antx", "ANT / ANTx on Raydium CLMM"],
  ["ant-antx-meteora", "ANT / ANTx on Meteora DLMM"],
  ["avgo-avgox", "AVGO / AVGOx on Raydium CLMM"],
  ["cbbtc-lbtc", "cbBTC / LBTC on Aerodrome"],
  ["cbbtc-tbtc", "cbBTC / tBTC on Uniswap v3"],
  ["cbbtc-wbtc", "cbBTC / WBTC on Raydium CLMM"],
  ["cbbtc-wbtc-73afb9", "cbBTC / WBTC on Uniswap v3"],
  ["cbbtc-wbtc-meteora", "cbBTC / WBTC on Meteora DLMM"],
  ["cbbtc-wbtc-orca", "cbBTC / WBTC on Orca"],
  ["cbbtc-wbtc-orca-5bps", "cbBTC / WBTC on Orca, second pool"],
  ["cbbtc-wbtc-uniswap", "cbBTC / WBTC on Uniswap v4"],
  ["cbeth-weth", "cbETH / WETH on Aerodrome"],
  ["crcl-crclon", "CRCL / CRCLon on Uniswap v4"],
  ["gme-gmeon", "GME / GMEon on Uniswap v4"],
  ["googl-googlon", "GOOGL / GOOGLon on Uniswap v4"],
  ["googl-googlx", "GOOGL / GOOGLx on Raydium CLMM"],
  ["hood-hoodx", "HOOD / HOODx on Raydium CLMM"],
  ["intc-intcx-raydium-1bps", "INTC / INTCx on Raydium CLMM, first pool"],
  ["intc-intcx-raydium-10bps", "INTC / INTCx on Raydium CLMM, second pool"],
  ["meta-metaon", "META / METAon on Uniswap v4"],
  ["mrvl-mrvlx", "MRVL / MRVLx on Raydium CLMM"],
  ["mstr-mstron", "MSTR / MSTRon on Uniswap v4"],
  ["mstr-mstrx", "MSTR / MSTRx on Raydium CLMM"],
  ["nvda-nvdaon", "NVDA / NVDAon on Uniswap v4"],
  ["nvda-nvdax-meteora", "NVDA / NVDAx on Meteora DLMM"],
  ["nvda-nvdax-orca", "NVDA / NVDAx on Orca"],
  ["nvda-nvdax-raydium-5bps", "NVDA / NVDAx on Raydium CLMM, first pool"],
  ["nvda-nvdax-raydium-25bps", "NVDA / NVDAx on Raydium CLMM, second pool"],
  ["qqq-qqqon", "QQQ / QQQon on Uniswap v4"],
  ["qqq-qqqx", "QQQ / QQQx on Meteora DLMM"],
  ["skhy-skhyx", "SKHY / SKHYx on Raydium CLMM"],
  ["sndk-sndkx", "SNDK / SNDKx on Raydium CLMM"],
  ["sol-hsol", "SOL / hSOL on Raydium CLMM"],
  ["sol-hsol-meteora", "SOL / hSOL on Meteora DLMM"],
  ["sol-jupsol", "SOL / JupSOL on Orca"],
  ["spcx-spcxon", "SPCX / SPCXon on Uniswap v4"],
  ["spcx-spcxx", "SPCX / SPCXx on Raydium CLMM"],
  ["spcx-spcxx-byreal", "SPCX / SPCXx on Byreal"],
  ["spcx-spcxx-meteora", "SPCX / SPCXx on Meteora DLMM"],
  ["spcx-spcxx-orca", "SPCX / SPCXx on Orca"],
  ["spy-spyon", "SPY / SPYon on Uniswap v4"],
  ["spy-spyx", "SPY / SPYx on Raydium CLMM"],
  ["spy-spyx-meteora", "SPY / SPYx on Meteora DLMM"],
  ["tsla-tslaon", "TSLA / TSLAon on Uniswap v4"],
  ["tsla-tslax", "TSLA / TSLAx on Raydium CLMM"],
  ["tsla-tslax-meteora", "TSLA / TSLAx on Meteora DLMM"],
  ["ttwo-ttwox", "TTWO / TTWOx on Raydium CLMM"],
  ["weth-wsteth", "WETH / wstETH on Aerodrome"],
] as const;

function guideQa(slug: string, id: string, locale: "en" | "zh-hans") {
  const page = locale === "en"
    ? GUIDE_PAGES.find((each) => each.slug === slug)
    : ZH_HANS_GUIDES.find((each) => each.slug === slug);
  const qa = page?.qas.find((each) => each.id === id);
  if (!qa) throw new Error(`Missing guide Q&A ${slug} ${id} (${locale})`);
  return qa;
}

/** `/llms.txt` (llmstxt.org): a plain-text map of the public site for AI assistants and answer engines. */
export function buildLlmsTxt(): string {
  const docs = DOCS_PAGES.map((page) => `- [${page.title}](${url(page.href)}): ${page.metaDescription}`);
  // Appended section: the translated pages, at their /zh-hans URLs (each has an English pair listed above).
  const zh = (path: string) => url(localizedPath(path, "zh-hans"));
  const guides = getT("zh-hans", "guides");
  const zhHans = [
    `- [${homepageCopy("zh-hans").meta.title}](${zh("/")}): ${homepageCopy("zh-hans").meta.description}`,
    `- [${ZH_HANS_LEARN_INDEX.title}](${zh(ZH_HANS_LEARN_INDEX.path)}): ${ZH_HANS_LEARN_INDEX.metaDescription}`,
    ...ZH_HANS_GUIDES.map((page) => `- [${page.title}](${zh(page.path)}): ${page.metaDescription}`),
    `- ${guideQa("what-is-a-same-stock-lp-pool", "xstocks-tools", "zh-hans").question} ${guideAnswerText(guideQa("what-is-a-same-stock-lp-pool", "xstocks-tools", "zh-hans"))}`,
    // The pools list only: the zh pool pages are noindex (coverage NOINDEX), so they are not listed.
    `- [${poolsCopy("zh-hans").meta.title}](${zh(APP_ROUTES.rwaPairs)}): ${poolsCopy("zh-hans").meta.description}`,
    `- [${ZH_HANS_FAQ_PAGE.title}](${zh(FAQ_ROUTE)}): ${ZH_HANS_FAQ_PAGE.metaDescription}`,
    `- ${ZH_HANS_FAQ_COMPOUND_REBALANCE.question} ${ZH_HANS_FAQ_COMPOUND_REBALANCE.answer}`,
    `- [${getT("zh-hans", "mcp")("metaTitle")}](${zh("/mcp")}): ${getT("zh-hans", "mcp")("metaDescription")}`,
    ...DOCS_PAGES.flatMap((page) => {
      const own = ZH_HANS_DOCS_PAGES[page.slug];
      return own ? [`- [文档：${own.title}](${zh(page.href)}): ${own.metaDescription}`] : [];
    }),
    `- [${guides("blogIndexTitle")}](${zh("/blog")}): ${guides("blogIndexMetaDescription")}`,
    ...listBlogArticles(ZH_HANS_BLOG_DIR).map((article) => `- [博客：${article.title}](${zh(articleCanonicalPath(article.slug))}): ${article.description}`),
  ];
  const blog = listBlogArticles().map(
    (article) => `- [Blog: ${article.title}](${url(articleCanonicalPath(article.slug))}): ${article.description}`,
  );

  return `# SoFinance

> SoFinance (${CANONICAL_SITE_URL}) is a self-custodial tool for providing liquidity to same-stock pools of tokenized stocks, on Solana and Robinhood Chain. Both sides of a pool are the same underlying stock from two issuers: on Solana a Backpack Securities token and the xStocks token on Raydium CLMM or Meteora DLMM (for example SPCX/SPCXx, MSTR/MSTRx), on Robinhood Chain a Robinhood stock token and the Ondo Global Markets token on Uniswap v4 (for example NVDA/NVDAon). You pick a pool and a price range, review a preview, and open the position from your own wallet. While the pool price is inside your range, the position collects a share of the trading fees that swappers pay. SoFinance never holds your keys or funds.

SoFinance is not a broker, does not sell stocks, and does not issue tokens. It builds transactions; your wallet signs them. ${FAQ_RISK_LINE}

## What it does

- Lists same-stock pools on Solana (Raydium CLMM and Meteora DLMM, Backpack Securities and xStocks tokens) and Robinhood Chain (Uniswap v4 pools with a reviewed StablePairHook, Robinhood and Ondo Global Markets tokens), with fee tier, TVL and 24h volume.
- Suggests a range: on Solana the app prices range presets (Micro, Tight, Standard, Wide) against the last 7 full days of volume and current liquidity. You can override the suggestion.
- Opens the position: if your wallet does not hold the two tokens in the right ratio, part of the deposit is swapped into the pool tokens first. Solana transactions are simulated again before they are sent.
- Manages the position: on Solana, add liquidity, compound collected fees back into the position, or withdraw at any time; on Robinhood Chain, close the position at any time, which returns both pool tokens and the fees it has collected.
- Wallets: for Solana pools, a Solana browser wallet such as Phantom (any wallet the browser exposes through the Wallet Standard); for Robinhood Chain, an EVM browser wallet found through EIP-6963 (MetaMask listed first) or the browser's default injected wallet.
- Works with AI agents: an MCP server at ${CANONICAL_SITE_URL}/api/mcp lets an AI assistant list the Solana pools (Raydium and Meteora) and their 7-day range fee APR estimates without signing in. The same server has two read-only tools for Coinbase tokenized-stock pools on Base (Aerodrome Slipstream and Uniswap v4) and a range from past hourly closes; they do not prepare a transaction. A third Base tool prepares an unsigned Uniswap v4 add-liquidity transaction. It does not sign or broadcast, and it refuses a request geolocated in the US. With a wallet token from ${url(APP_ROUTES.ai)} it can also quote, and prepare unsigned, simulated transactions to open, add to, compound or withdraw a Raydium position. Your wallet signs each one. Robinhood Chain pools are not available through MCP.
- SoFinance does not move or re-center your range automatically. If price leaves your range, you decide whether to wait, change range, or withdraw.

## How LP fees work here

- Traders who swap through a pool pay that pool's fee. Liquidity providers whose range contains the current price share those fees in proportion to their active liquidity.
- Out of range means no fees: while the pool price is outside your range, that position collects nothing until price comes back or you change range.
- Same-stock pools usually trade close to 1:1, which allows narrow ranges. Narrow ranges show a higher estimated fee APR and leave range sooner.
- Pool fee APR = (24h pool fees / TVL) x 365. It is a pool-level, gross estimate from a recent window, not a personal result, and it ignores impermanent loss and costs. The Robinhood Chain hook fee is dynamic, so its estimate uses the current fee rate.

## Costs

- SoFinance protocol fee: 10 basis points (0.10%), only when a swap is made for you, taken inside the transaction you sign.
  - Solana: on the swapped part of a deposit when opening or adding (in the input token), on harvested tokens swapped when compounding, and on tokens converted when withdrawing to USDC or another single token. Withdrawing as the two original tokens: no SoFinance fee.
  - Robinhood Chain: on the tokens the swap returns when opening a position. Closing a position: no SoFinance fee; it returns the two pool tokens (no convert-to-USDC exit).
- Network fees, plus on Solana small account deposits that mostly come back when you close the position.
- Swap route costs and price impact; swaps have a price-protection limit and fail rather than fill worse.

## Risks

- Liquidity providing is not risk-free. You can end up with less value than if you had held the tokens.
- The two versions of the same stock can trade at a temporary premium or discount to each other; the token mix in your position shifts as price moves (impermanent loss).
- Out of range: no trading fees collected.
- Smart contract risk in Raydium, Meteora, Uniswap v4 and its hooks, Jupiter, token programs and related onchain programs.
- Regional restrictions: token issuers and venues restrict who may hold or trade these assets (for example, xStocks are not offered to US persons). That is outside SoFinance's control.

## Supported pools

Live list: ${url(APP_ROUTES.rwaPairs)} (it changes as pools are created or delisted). As of ${LLMS_POOLS_AS_OF}:

Solana (Raydium CLMM, 20 pools):
${SOLANA_RAYDIUM_POOLS.map((pool) => `- ${pool}`).join("\n")}

Solana (Meteora DLMM, 2 pools):
${SOLANA_METEORA_POOLS.map((pool) => `- ${pool}`).join("\n")}

Robinhood Chain (Uniswap v4, StablePairHook, 11 pools):
${ROBINHOOD_CHAIN_POOLS.map((pool) => `- ${pool}`).join("\n")}

## Pool pages

Public pool pages as of ${LLMS_POOL_PAGES_AS_OF}. The live list is ${url(APP_ROUTES.rwaPairs)}.

${PUBLIC_POOL_PAGES.map(([slug, label]) => `- [${label}](${url(`/pools/${slug}`)})`).join("\n")}

## Guides

- [Pricing](${url(GUIDE_ROUTES.fees)}): zero performance fee; withdrawing as the two pool tokens costs 0
- [What is a same-stock LP pool?](${url(GUIDE_ROUTES.whatIsSameStock)})
- ${guideQa("what-is-a-same-stock-lp-pool", "xstocks-tools", "en").question} ${guideAnswerText(guideQa("what-is-a-same-stock-lp-pool", "xstocks-tools", "en"))}
- [How to open an LP position (Raydium, Meteora, Robinhood Chain)](${url(GUIDE_ROUTES.howToOpen)})
- [Impermanent loss on same-stock pools](${url(GUIDE_ROUTES.impermanentLoss)})
- [TSLA same-stock LP (TSLA/TSLAx)](${url(GUIDE_ROUTES.tslaUseCase)})
- [SPCX same-stock LP (SPCX/SPCXx)](${url(GUIDE_ROUTES.spcxUseCase)})

## Docs

${docs.join("\n")}
- [FAQ](${url(FAQ_ROUTE)}): plain answers on LP fees, tokenized stocks and buying stocks onchain
- ${FAQ_COMPOUND_REBALANCE.question} ${FAQ_COMPOUND_REBALANCE.answer}

## Optional

- [App: same-stock pools](${url(APP_ROUTES.rwaPairs)})
- [Use with an AI agent (MCP)](${url(APP_ROUTES.ai)})
- [SoFinance CoinGecko RWA MCP](${url("/mcp")}): ${getT("en", "mcp")("metaDescription")}
${blog.join("\n")}
- [X: @SoFinancelab](${SOCIAL_LINKS.x.href})

## Simplified Chinese pages (简体中文页面)

${zhHans.join("\n")}
`;
}

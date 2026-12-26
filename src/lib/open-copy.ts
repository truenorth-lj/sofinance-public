import type { Locale } from "@/i18n/config";
import { APR_ESTIMATE_CAVEAT, APR_ESTIMATE_LABEL, BEST_HELP, BEST_LABEL } from "@/lib/range-apr/copy";
import { unavailableReasonText } from "@/lib/range-apr/format";
import type { RangeAprUnavailableReason } from "@/lib/range-apr/range-apr";
import { formatRangeStatus } from "@/lib/position-label";
import { centerRangeLabel } from "@/lib/open-range-center";
import { SOLANA_SWAP_FEE_BPS } from "@/lib/dex/fees";
import { solanaDepositFeeHelp } from "@/lib/solana-fee-copy";

/**
 * Copy of the Create-position dialogs (Meteora registry open, the shared form and chrome, the range picker, the
 * Robinhood Chain open), per locale. English is the existing wording, so English output is unchanged; shared pieces read
 * it through `useLocale()`, which is English outside a zh tree (the app pages). Server and tx-pipeline text stays English
 * at its source (they never import i18n): `reason()` maps the known messages to the locale here, at the UI edge, and
 * shows anything unknown as it came. Numbers stay en-US.
 */
type MintPair = { mintA?: string | null; mintB?: string | null };
type FeeRuleLike = { kind: "none" } | { kind: "swap-input-bps" | "swap-output-bps" | "harvest-bps" | string; bps: number };

type OpenCopy = {
  /** A server, quote, tx or range reason (English at its source), in this locale; unknown text passes through. */
  reason: (english: string) => string;
  chrome: { title: string; closeCreate: string; close: string; waitUntilSent: string; risks: string };
  form: { inputAsset: string; selectToken: string; amount: string; max: string; connectWallet: string; center: (pool: MintPair) => string; notSupportedYet: string; quickPicks: string };
  picker: {
    priceRange: string; presetsAria: string; estimating: string; estimateError: string; enterMinMax: string;
    unavailable: (reason: RangeAprUnavailableReason) => string;
    inRange: (pct: string, preview: boolean, deposit: string) => string; lowConfidence: string;
    bestExplainer: (resolved: string, deposit: string | null) => string; otherRanges: string;
    aprLabel: string; about: (label: string) => string; caveat: string; best: string; bestHelp: string; feeAprLink: string;
    findingBest: string; custom: string; minMax: string; minPrice: string; maxPrice: string; min: string; max: string;
    /** A preset's help tip (Micro's), given in English. */
    presetHelp: (english: string) => string;
    /** A preset band: "±2 steps" for Micro, else "±0.05%". */
    band: (english: string) => string;
    /** Same-asset pair pricing display: "Market 1.00054 · 1:1 · premium +5.4 bps". */
    sameAssetPrice: (market: string, premium: string) => string;
    /** Range preset strategy labels for same-asset pairs. */
    strategyLabels: { "market-centered": string; "fair-centered": string; "cover-both": string };
    /** Range preset strategy explanations for same-asset pairs. */
    strategyExplain: { "market-centered": string; "fair-centered": string; "cover-both": string };
  };
  modal: {
    explainer: string; solRefused: string; noRangeFits: string; loadingRanges: string; gettingQuote: string;
    range: (lower: string, upper: string, units: number, unit: string) => string;
    statusTitle: string; status: (side: string | null | undefined) => string | null; rangeStatus: (side: string | null | undefined) => string | null;
    feeLine: (rule: FeeRuleLike, swapNoun: string) => string; feeAbout: (amount: string, symbol: string) => string;
    networkFee: string; solReserve: string; approveSteps: (steps: number) => string;
    solShort: (need: string, have: string, missing: string) => string;
    decimals: (decimals: number) => string; aboveZero: string; notEnough: (symbol: string, have: string) => string;
    addSolShortfall: (have: string) => string;
    success: string; step: (step: number, of: number) => string; create: string;
    rent: (english: string) => string;
  };
  tx: {
    preparing: string; wallet: string; confirming: string; secondsLeft: (seconds: number) => string;
    solscan: string; tryAgain: string; stepOnSolscan: (step: number) => string; dismiss: string;
  };
  raydium: {
    explainer: string; assetPlaceholder: string;
    /** Field label (English key) and its help tip. */
    field: (label: string) => string; help: (label: string) => string;
    totalCostHelp: (pct: string, symbol: string) => string;
    feesDetails: string; upfront: (amount: string) => string; secondsLeft: (seconds: number) => string; expired: string;
    upfrontNote: string; fetching: string; solTwoStep: string;
    pendingSwap: (label: string) => string; pendingSwapNote: (until: string) => string; continue2: string; dismiss: string; viewSwap: string;
    freshQuote: string; tryAgain: string; keepOpen: string; refresh: string; viewOriginal: string; checkStatus: string;
    unconfirmedSwap: string; viewOriginalSwap: string; checkingSwap: string; recheckSwap: string;
    opened: string; solscan: string; openInPositions: (suffix: string) => string; createAnother: string;
    submit: (pending: boolean, twoStep: boolean) => string; ineligible: string;
  };
  rhc: {
    subtitle: string; explainer: string; closeAria: string; switching: string; switchNetwork: string;
    checkingWallet: string; wrongNetwork: string; wrongNetworkBody: (address: string, purpose: string) => string;
    panelAria: string; stepsAria: string; signInWallet: string; confirmInWallet: string;
    stepLabel: (id: "approve" | "sign" | "execute", english: [string, string]) => [string, string]; stepProgress: (index: number, total: number) => string;
    deposit: (amount: string, symbol: string) => string;
    swap: (input: string, inSymbol: string, out: string, outSymbol: string, min: string, slippageBps: number, crossed: number) => string;
    noSwap: (symbol: string) => string; fee: (amount: string, symbol: string) => string;
    simulated: (block: string, used: boolean, gas: string) => string;
    /** The server's bilingual notes: zh shows the zh line only, English keeps both lines. */
    bilingual: boolean;
    txLabel: (kind: "approve" | "execute") => string; txStatus: (status: "pending" | "success" | "reverted" | "timeout") => string; positionNft: (id: string) => string;
    delisted: string; checkOriginal: string; checkOriginalButton: string;
    rangeMoved: (to: number, lower: number, upper: number, prevLower: number, prevUpper: number) => string; confirmRange: string;
    rangeLabel: string; ticks: (ticks: number) => string; estimate7d: string; preview: string;
  };
};

/** Raydium (legacy) open: field help, verbatim from the modal. */
const RAYDIUM_FIELD_HELP: Readonly<Record<string, string>> = {
  "Token A": "The conservative amount of token A available to open your LP position. The position may use less; any remaining tokens stay in your wallet.",
  "Token B": "The conservative amount of token B available to open your LP position. The position may use less; any remaining tokens stay in your wallet.",
  "Aligned range": "Your actual price range after alignment to the pool's supported ticks, expressed as token B per 1 token A.",
  "Status": "In range means the current pool price is within your selected range and the position can collect trading fees. It stops collecting trading fees while the price is outside the range.",
  "Quote validity": "Time remaining before this quote expires. Quotes refresh every 3 seconds, and transaction preparation obtains a fresh quote. Expired quotes cannot be signed.",
  "Total cost": "",
  "Refundable rent (NFT)": "Estimated account deposits for the position NFT, its token account and your personal position account. You can recover the corresponding deposits when the position and accounts are closed.",
  "Wallet token account rent": "Deposits to create missing wallet accounts for the two pool tokens. These accounts remain in your wallet after closing the position; their deposits can be recovered by closing them once empty.",
  "Non-refundable rent": "Estimated one-time cost to create shared protocol-position or tick-array accounts. These accounts remain after your position closes, so this cost is not returned to you.",
  "Network fee (est.)": "Estimated Solana transaction fee, confirmed during preparation. It is separate from your investment and account deposits.",
  "Wallet SOL": "Your wallet's total SOL balance. Keep enough SOL to cover account deposits and network fees in addition to your investment.",
  "Protocol fee": solanaDepositFeeHelp(SOLANA_SWAP_FEE_BPS),
};

const ZH_FIELD: Record<string, [string, string]> = {
  "Token A": ["代币 A", "可用于开 LP 仓位的代币 A 保守数量。仓位可能用得更少；剩余代币留在你的钱包中。"],
  "Token B": ["代币 B", "可用于开 LP 仓位的代币 B 保守数量。仓位可能用得更少；剩余代币留在你的钱包中。"],
  "Aligned range": ["对齐后的区间", "按该池支持的 tick 对齐后的实际价格区间，以每 1 个代币 A 对应的代币 B 表示。"],
  "Status": ["状态", "“区间内”表示当前池内价格在你选择的区间内，仓位可以收取交易手续费。价格超出区间时，仓位停止收取交易手续费。"],
  "Quote validity": ["报价有效期", "此报价过期前的剩余时间。报价每 3 秒刷新一次，准备交易时会获取新的报价。过期的报价无法签名。"],
  "Total cost": ["总成本", ""],
  "Refundable rent (NFT)": ["可退还的账户租金（NFT）", "仓位 NFT、其代币账户和你的个人仓位账户的预估账户押金。关闭仓位和账户后，可以取回相应押金。"],
  "Wallet token account rent": ["钱包代币账户租金", "为两种池内代币创建缺少的钱包账户所需的押金。平仓后这些账户仍留在你的钱包中；清空后关闭即可取回押金。"],
  "Non-refundable rent": ["不可退还的账户租金", "创建共享的 protocol-position 或 tick-array 账户的预估一次性成本。这些账户在你平仓后仍然存在，因此这笔成本不会退还给你。"],
  "Network fee (est.)": ["网络费（估算）", "预估的 Solana 交易费，在准备交易时确认。它与你的投入资金和账户押金分开计算。"],
  "Wallet SOL": ["钱包 SOL", "你钱包中的 SOL 总余额。除了投入资金外，请留足 SOL 支付账户押金和网络费。"],
  "Protocol fee": ["协议费", "SoFinance 对你存入资金中被兑换的部分收取 0.10%，以你存入的代币计，作为该笔兑换中的 Jupiter 平台费。未经兑换直接存入的部分不收费。不会另行转账到费用钱包。这不是对 LP 手续费收取的业绩费。"],
};

const FEE_SWAPPED_EN = (swapNoun: string) => (swapNoun ? `the part we swap ${swapNoun}` : "the part we swap");

export function englishFeeLine(rule: FeeRuleLike, swapNoun: string): string {
  if (rule.kind === "none") return "No platform fee.";
  const percent = `${(rule as { bps: number }).bps / 100}%`;
  if (rule.kind === "swap-input-bps") return `A ${percent} platform fee applies only to ${FEE_SWAPPED_EN(swapNoun)}; nothing is charged on the rest.`;
  if (rule.kind === "swap-output-bps") return `A ${percent} platform fee applies only to the swapped output.`;
  return `A ${percent} platform fee applies to the harvested fees.`;
}

const EN_STEP_IN_RANGE_TITLE = "In range means the current pool price is within your selected range and the position can collect trading fees. It stops collecting trading fees while the price is outside the range.";

/** Adds a next step to common open failures without changing the server's original sentence. */
export function withOpenNextStep(english: string): string {
  if (/Protocol fee (?:wSOL )?account/i.test(english) && !/Try USDC/.test(english)) {
    return `${english} Try USDC, USDT, SOL, or the pool's other token.`;
  }
  if (/price moved past|slippage|PriceSlippage|6017/i.test(english) && !/Refresh the quote/.test(english)) {
    return `${english} Refresh the quote and try again, or enter a smaller amount.`;
  }
  if (/^Not enough .+: your wallet has .+\.$/.test(english) && !/Lower the amount/.test(english)) {
    return `${english} Lower the amount or add more of that token.`;
  }
  if ((/^Not enough .+\(you have /.test(english) || /^Not enough SOL \(you can use /.test(english) || /^Insufficient tokens or SOL/.test(english))
    && !/Lower the amount/.test(english)) {
    return `${english} Lower the amount or add more of that token.`;
  }
  return english;
}

function withOpenNextStepZh(localized: string, english: string): string {
  if (/Protocol fee (?:wSOL )?account/i.test(english) && !/请改用/.test(localized)) {
    return `${localized} 请改用 USDC、USDT、SOL 或该池的另一种代币。`;
  }
  if (/price moved past|slippage|PriceSlippage|6017/i.test(english) && !/请刷新报价/.test(localized)) {
    return `${localized} 请刷新报价后重试，或输入更小的数量。`;
  }
  if (/^Not enough .+: your wallet has .+\.$/.test(english) && !/请降低数量/.test(localized)) {
    return `${localized} 请降低数量或添加更多该代币。`;
  }
  if ((/^Not enough .+\(you have /.test(english) || /^Not enough SOL \(you can use /.test(english) || /^Insufficient tokens or SOL/.test(english))
    && !/请降低数量/.test(localized)) {
    return `${localized} 请降低数量或添加更多该代币。`;
  }
  return localized;
}

const EN: OpenCopy = {
  reason: (english) => withOpenNextStep(english),
  chrome: { title: "Create position", closeCreate: "Close create position", close: "Close", waitUntilSent: "Wait until the transaction is sent", risks: "Read risks before you confirm" },
  form: { inputAsset: "Input asset", selectToken: "Select a token", amount: "Amount", max: "Max", connectWallet: "Connect wallet", center: centerRangeLabel, notSupportedYet: "Not supported yet", quickPicks: "Small amount examples" },
  picker: {
    priceRange: "Price range (B per 1 A)", presetsAria: "Price range presets", estimating: "Estimating…",
    estimateError: "Estimate unavailable right now. Creating a position is not affected.", enterMinMax: "Enter a min and max price to see an estimate.",
    unavailable: unavailableReasonText,
    inRange: (pct, preview, deposit) => `About ${pct}% of recent volume traded inside this range. ${preview ? "Preview assumes a" : "For a"} ~${deposit} deposit; assumes price stays in range.`,
    lowConfidence: "Low confidence: thin or patchy recent trading, so treat this as a rough guide.",
    bestExplainer: (resolved, deposit) => `${BEST_LABEL} for this pool is ${resolved}: the highest estimated fee APR of the candidate ranges over the last 7 days${deposit ? ` for a ~${deposit} deposit` : ""}. Not a prediction.`,
    otherRanges: "Other ranges", aprLabel: APR_ESTIMATE_LABEL, about: (label) => `About ${label}`, caveat: APR_ESTIMATE_CAVEAT,
    best: BEST_LABEL, bestHelp: BEST_HELP, feeAprLink: "Fee APR", findingBest: "Finding the best range…", custom: "Custom", minMax: "Min–max",
    minPrice: "Minimum price", maxPrice: "Maximum price", min: "Min", max: "Max", presetHelp: (english) => english, band: (english) => english,
    sameAssetPrice: (market, premium) => `Market ${market} · 1:1 · ${premium}`,
    strategyLabels: {
      "market-centered": "Market-centred",
      "fair-centered": "1:1-centred",
      "cover-both": "Cover both",
    },
    strategyExplain: {
      "market-centered": "Follows where volume is trading",
      "fair-centered": "Assumes market converges to 1:1",
      "cover-both": "Covers both prices with buffer",
    },
  },
  modal: {
    explainer: "Choose a wallet asset and price range. We swap into the pool tokens as needed, then create a new LP position.",
    solRefused: "SOL can't be used to open a position. Use one of the listed tokens.",
    noRangeFits: "No range of this pool fits one position, so it is not available to open yet.",
    loadingRanges: "Loading this pool's ranges…", gettingQuote: "Getting a quote…",
    range: (lower, upper, units, unit) => `Range: ${lower} – ${upper} (${units} ${unit}s)`,
    statusTitle: EN_STEP_IN_RANGE_TITLE, rangeStatus: formatRangeStatus, status: (side) => { const text = formatRangeStatus(side); return text === null ? null : `Status: ${text}`; },
    feeLine: englishFeeLine, feeAbout: (amount, symbol) => ` About ${amount} ${symbol} on this open.`,
    networkFee: "Network fee is set by your wallet.",
    solReserve: "Keep some SOL beyond the rent. Your wallet may add a priority fee to each step (often about 0.001–0.002 SOL), and that fee must also fit in your SOL.",
    approveSteps: (steps) => `Your wallet asks you to approve ${steps} transactions, one after the other.`,
    solShort: (need, have, missing) => `Not enough SOL: this open needs about ${need} SOL (rent, network fees, temporary swap accounts and a small reserve), and your wallet has ${have} SOL. Add about ${missing} SOL to open.`,
    decimals: (decimals) => `Enter an amount with at most ${decimals} decimals.`, aboveZero: "Enter an amount above zero.",
    notEnough: (symbol, have) => `Not enough ${symbol}: your wallet has ${have}. Lower the amount or add more ${symbol}.`,
    addSolShortfall: (have) => `Not enough SOL: this add needs the 0.01 SOL reserve plus fees, and your wallet has ${have} SOL.`,
    success: "Position opened. It shows under My positions.", step: (step, of) => `Step ${step} of ${of}`, create: "Create position",
    rent: (english) => english,
  },
  tx: {
    preparing: "Preparing the transaction…", wallet: "Confirm in your wallet…", confirming: "Confirming on Solana…",
    secondsLeft: (seconds) => ` About ${seconds} s left.`, solscan: "View on Solscan", tryAgain: "Try again", stepOnSolscan: (step) => `Step ${step} on Solscan`, dismiss: "Dismiss",
  },
  raydium: {
    explainer: "Choose a wallet asset and price range. We swap into the pool tokens as needed, then create a new LP position and add liquidity in one transaction.",
    assetPlaceholder: "Select SOL, USDC, USDT, or a pool token",
    field: (label) => label, help: (label) => RAYDIUM_FIELD_HELP[label] ?? "",
    totalCostHelp: (pct, symbol) => `Estimated round-trip cost: about ${pct}% (assuming you open the position, immediately withdraw, and swap back to ${symbol}). This conservative estimate includes swap fees, price impact, and slippage tolerance. It does not block signing.`,
    feesDetails: "Fees & details", upfront: (amount) => `~${amount} upfront`, secondsLeft: (seconds) => `${seconds} seconds remaining`, expired: "Expired",
    upfrontNote: "Upfront costs include refundable account deposits, one-time account setup and the estimated network fee. These are separate from your investment. Quotes refresh every 3 seconds. USDC values use the current Jupiter SOL/USDC reference price, refreshed every minute. Network fees and account rent are paid in SOL. The protocol fee is 10 bps of the token you deposit, taken inside the Jupiter swap on the swapped part only.",
    fetching: "Fetching the best price on Jupiter",
    solTwoStep: "SOL deposits take two wallet approvals: 1/2 swaps your SOL to a pool token, and 2/2 opens the position with exactly what the swap delivered. The 10 bps protocol fee is included in both the swap and the open.",
    pendingSwap: (label) => `Your wallet already has ${label} from step 1/2 (the SOL swap you just made). Open the position with it?`,
    pendingSwapNote: (until) => `Step 2/2 deposits exactly this amount and includes the 10 bps protocol fee. Amount and input asset edits don't apply to it; you can still change the range. Available until ${until}.`,
    continue2: "Continue (2/2)", dismiss: "Dismiss", viewSwap: "View swap on Solscan",
    freshQuote: "Getting a fresh quote…", tryAgain: "Try again", keepOpen: "Keep this window open until the transaction is sent.", refresh: "Refresh quote",
    viewOriginal: "View original transaction on Solscan", checkStatus: "Check transaction status",
    unconfirmedSwap: "Your SOL swap still needs confirmation. Check it before opening another position.", viewOriginalSwap: "View original swap on Solscan",
    checkingSwap: "Checking original swap…", recheckSwap: "Recheck original SOL swap",
    opened: "Position opened", solscan: "View on Solscan", openInPositions: (suffix) => `Open in Positions${suffix}`, createAnother: "Create another position",
    submit: (pending, twoStep) => (pending ? "Continue open (2/2)" : twoStep ? "Create position (2 steps)" : "Create position"), ineligible: "ineligible",
  },
  rhc: {
    subtitle: "Robinhood Chain",
    explainer: "One Uniswap v4 transaction: swap the part you need, open the position and return any leftover. Every step is simulated before MetaMask asks you to sign. Closing is in My positions, with no SoFinance fee.",
    closeAria: "Close Robinhood Chain position", switching: "Switching…", switchNetwork: "Switch to Robinhood Chain",
    checkingWallet: "Checking your EVM wallet…", wrongNetwork: "Wrong network",
    wrongNetworkBody: (address, purpose) => `Your EVM wallet${address ? ` (${address})` : ""} is on another network. Switch to Robinhood Chain to ${purpose}.`,
    panelAria: "Open a Robinhood Chain position", stepsAria: "Wallet steps", signInWallet: "Sign in wallet", confirmInWallet: "Confirm in wallet",
    stepLabel: (_id, english) => english, stepProgress: (index, total) => `Step ${index}/${total}`,
    deposit: (amount, symbol) => `Deposit ${amount} ${symbol}`,
    swap: (input, inSymbol, out, outSymbol, min, slippageBps, crossed) => `Swap ${input} ${inSymbol} → ≈${out} ${outSymbol} (min ${min}, slippage ${slippageBps} bps)${crossed ? `, crosses ${crossed} tick(s)` : ""}`,
    noSwap: (symbol) => `No swap needed: the range is on the ${symbol} side, so no fee.`,
    fee: (amount, symbol) => `SoFinance fee 0.10% of the swap output: ${amount} ${symbol}`,
    simulated: (block, used, gas) => `Simulated on Robinhood Chain at block ${block}; gas ${used ? "used" : "limit"} ${gas}.`,
    bilingual: true,
    txLabel: (kind) => (kind === "approve" ? "Approval" : "Open transaction"),
    txStatus: (status) => ({ pending: "waiting for confirmation…", success: "confirmed", reverted: "reverted", timeout: "not confirmed after 2 minutes; check the explorer" })[status],
    positionNft: (id) => ` · Position NFT #${id}`,
    delisted: "This pool is delisted; opening is disabled.", checkOriginal: "Check the original Robinhood Chain transaction before opening again.", checkOriginalButton: "Check original transaction",
    rangeMoved: (to, lower, upper, prevLower, prevUpper) => `The on-chain tick moved to ${to}. The range is now ${lower} to ${upper} (was ${prevLower}–${prevUpper}). Confirm to preview this range.`,
    confirmRange: "Confirm new range", rangeLabel: "Price range (minimum ±10 ticks)", ticks: (ticks) => `±${ticks} ticks`,
    estimate7d: "7-day estimate is shown on the pool card.", preview: "Preview open (simulated)",
  },
};

/** English server / quote / tx / range messages and their zh wording. Patterns are anchored; unknown text stays as is. */
const RESTRICTION_ZH: Record<string, string> = {
  "runs its issuer's transfer hook on every transfer": "每次转账都会运行发行方的转账钩子",
  "has transfers paused by its issuer": "已被发行方暂停转账",
  "charges a transfer fee": "会收取转账费",
};
const ZH_REASONS: ReadonlyArray<readonly [RegExp, (...groups: string[]) => string]> = [
  [/^This Meteora position is in a pool SoFinance does not support yet\.$/, () => "此 Meteora 仓位所在的流动性池 SoFinance 暂不支持。"],
  [/^This Meteora pool is not on SoFinance's pool list, so it can't be opened here yet\.$/, () => "此 Meteora 流动性池不在 SoFinance 的流动性池列表中，暂时无法在这里开仓。"],
  [/^This Meteora pool is disabled by Meteora right now\.$/, () => "此 Meteora 流动性池目前已被 Meteora 停用。"],
  [/^This range spans (\d+) bins, but one Meteora position holds at most (\d+), so it's not available to open yet\. Pick a narrower range\.$/, (w, m) => `此区间跨 ${w} 个 bin，但一个 Meteora 仓位最多容纳 ${m} 个，因此暂时无法开仓。请选择更窄的区间。`],
  [/^Not available to open yet: this range spans (\d+) (\w+)s, and one position holds at most (\d+)\.$/, (w, u, m) => `暂时无法开仓：此区间跨 ${w} 个 ${u}，一个仓位最多容纳 ${m} 个。`],
  [/^The "(\w+)" range is not offered for this pool\.$/, (id) => `此流动性池不提供“${id}”区间。`],
  [/^This range needs a shared Meteora account \(a bin array\) that doesn't exist yet\. Creating it costs SOL you would not get back, so SoFinance doesn't open it\. Pick a range closer to the current price\.$/,
    () => "此区间需要一个尚不存在的 Meteora 共享账户（bin array）。创建它会花费无法取回的 SOL，因此 SoFinance 不会开这个仓位。请选择更靠近当前价格的区间。"],
  [/^This range is far from the pool's starting price and needs the pool's bitmap extension account, which doesn't exist yet\. Creating it costs SOL you would not get back, so SoFinance doesn't open it\.$/,
    () => "此区间离该池的初始价格很远，需要该池尚不存在的 bitmap extension 账户。创建它会花费无法取回的 SOL，因此 SoFinance 不会开这个仓位。"],
  [/^This token can't be used to open this Meteora position\. Use SOL, USDC, USDT or one of the pool's two tokens\.$/, () => "不能用此代币开这个 Meteora 仓位。请使用 SOL、USDC、USDT 或该池的两种代币之一。"],
  [/^This token can't be used for this Orca position\. Use SOL, USDC, USDT or one of the pool's two tokens\.$/, () => "此代币不能用于这个 Orca 仓位。请使用 SOL、USDC、USDT 或该池的两种代币之一。"],
  [/^This token can't be used for this Byreal position\. Use SOL, USDC, USDT or one of the pool's two tokens\.$/, () => "不能用此代币存入这个 Byreal 仓位。请使用 SOL、USDC、USDT 或该池的两种代币之一。"],
  [/^Use one of the pool's tokens, SOL, USDC or USDT for this deposit\.$/, () => "请使用该池的代币、SOL、USDC 或 USDT 进行这笔存入。"],
  [/^Protocol fee wSOL account is not set up, so SOL input is unavailable right now\. No transaction was built; please use another token\.$/,
    () => "协议费 wSOL 账户尚未设置，因此目前无法使用 SOL 作为存入资产。未构建任何交易。"],
  [/^Protocol fee account for this input token is not set up, so it is unavailable as input right now\. No transaction was built; please use another token\.$/,
    () => "此存入代币的协议费账户尚未设置，因此目前无法使用该代币。未构建任何交易。"],
  [/^Pool price moved past the add-liquidity cap \(Raydium 6017\)\.$/, () => "池子价格已超出追加流动性上限（Raydium 6017）。"],
  [/^Pool price moved past the add-liquidity cap \(Raydium 6017\)\. Refresh the quote and try again, or enter a smaller amount\.$/,
    () => "池子价格已超出追加流动性上限（Raydium 6017）。请刷新报价后重试，或输入更小的数量。"],
  [/^This pool's token (\S+) (.+), so SoFinance can't move it safely\. Nothing was built\.$/, (token, what) =>
    `此流动性池的代币 ${token} ${what.split(" and ").map((part) => RESTRICTION_ZH[part] ?? part).join("，并且")}，因此 SoFinance 无法安全地转移它。未构建任何交易。`],
  [/^Your token account for (\S+) is frozen by the token's issuer, so it can't be used\.$/, (token) => `你的 ${token} 代币账户已被发行方冻结，无法使用。`],
  [/^Not enough SOL: this open needs about ([\d.]+) SOL \((?:the ([\d.]+) SOL you deposit, )?position rent ([\d.]+) SOL, refunded when you fully withdraw, plus ([\d.]+) SOL for new token accounts, ([\d.]+) SOL for temporary swap accounts, network fees and a ([\d.]+) SOL reserve\), and your wallet has ([\d.]+) SOL\. Add about ([\d.]+) SOL to open\. Your wallet may also add a priority fee to each step, which must fit in your SOL\.$/,
    (need, deposit, rent, accounts, swap, reserve, have, missing) => `SOL 不足：本次开仓约需 ${need} SOL（${deposit ? `存入的 ${deposit} SOL、` : ""}仓位账户租金 ${rent} SOL，全部提取时退还；另加新代币账户 ${accounts} SOL、临时兑换账户 ${swap} SOL、网络费和 ${reserve} SOL 预留），你的钱包有 ${have} SOL。请再添加约 ${missing} SOL 后开仓。你的钱包可能还会为每一步加收优先费，这部分也需要从你的 SOL 中支付。`],
  [/^Not enough SOL: this open needs about ([\d.]+) SOL \((?:the ([\d.]+) SOL you deposit, )?position rent ([\d.]+) SOL, refunded when you fully withdraw, plus ([\d.]+) SOL for new token accounts, ([\d.]+) SOL for shared tick-array storage, ([\d.]+) SOL for temporary swap accounts, network fees and a ([\d.]+) SOL reserve\), and your wallet has ([\d.]+) SOL\. Add about ([\d.]+) SOL to open\. Your wallet may also add a priority fee to each step, which must fit in your SOL\.$/,
    (need, deposit, rent, accounts, ticks, swap, reserve, have, missing) => `SOL 不足：本次开仓约需 ${need} SOL（${deposit ? `存入的 ${deposit} SOL、` : ""}仓位账户租金 ${rent} SOL，全部提取时退还；另加新代币账户 ${accounts} SOL、共享 tick-array 存储 ${ticks} SOL、临时兑换账户 ${swap} SOL、网络费和 ${reserve} SOL 预留），你的钱包有 ${have} SOL。请再添加约 ${missing} SOL 后开仓。你的钱包可能还会为每一步加收优先费，这部分也需要从你的 SOL 中支付。`],
  [/^Not enough SOL: this deposit uses ([\d.]+) SOL plus about ([\d.]+) SOL for network fees, token accounts and the reserve, and your wallet has ([\d.]+) SOL\. Lower the amount or add about ([\d.]+) SOL\.$/,
    (deposit, need, have, missing) => `SOL 不足：这笔存入使用 ${deposit} SOL，另需约 ${need} SOL 支付网络费、代币账户和预留，你的钱包有 ${have} SOL。请降低数量或再添加约 ${missing} SOL。`],
  [/^Your wallet holds (\d+) raw units of the input token but this deposit needs (\d+)\. Lower the amount or add more\.$/, (have, need) => `你的钱包持有 ${have} 个最小单位的输入代币，但这笔存入需要 ${need} 个。请降低数量或添加更多。`],
  [/^Not enough SOL to finish step 2 of 2: add about ([\d.]+) SOL, or close the empty position to get its rent back\.$/, (missing) => `SOL 不足，无法完成第 2 步（共 2 步）：请添加约 ${missing} SOL，或关闭空仓位以取回其账户租金。`],
  [/^The Meteora position account was not found on chain\. If you just ran step 1 of 2, wait a few seconds for it to confirm and try again\.$/, () => "链上找不到这个 Meteora 仓位账户。如果你刚完成第 1 步（共 2 步），请等几秒钟让它确认后再试。"],
  [/^Your pool token accounts from step 1 of 2 are missing\. Wait for step 1 to confirm and try again\.$/, () => "第 1 步（共 2 步）创建的流动性池代币账户不存在。请等待第 1 步确认后再试。"],
  [/^This amount is too small to add to every price step in this range\. Try at least (.+)\.$/, (min) => `这个数量太小，无法存入此区间的每个价格档位。请至少输入 ${min}。`],
  [/^This amount is too small to add to every price step in this range\. Try a larger amount\.$/, () => "这个数量太小，无法存入此区间的每个价格档位。请输入更大的数量。"],
  [/^We couldn't check whether this amount is enough for every price step right now\. Try again in a moment\.$/, () => "暂时无法检查这个数量是否足够存入每个价格档位。请稍后再试。"],
  [/^Can't work out how much SOL this open needs \(the quote did not include network fees, temporary swap accounts and the reserve\), so it is blocked to avoid running out of SOL midway\. Try again in a moment\.$/,
    () => "无法算出本次开仓需要多少 SOL（报价未包含网络费、临时兑换账户和预留），为避免中途 SOL 不足，已暂停开仓。请稍后再试。"],
  [/^We couldn't load this pool right now\. Try again in a few minutes\.$/, () => "暂时无法加载此流动性池。请几分钟后再试。"],
  [/^This pool's price ranges could not be worked out, so it can't be opened right now: (.+)$/s, (inner) => `无法算出此流动性池的价格区间，因此目前无法开仓：${zhReason(inner)}`],
  [/^The quote could not be loaded \(server error (\d+)\)\. Try again in a moment\.$/, (code) => `无法加载报价（服务器错误 ${code}）。请稍后再试。`],
  [/^The quote could not be loaded\. Try again in a moment\.$/, () => "无法加载报价。请稍后再试。"],
  [/^You cancelled in your wallet\. Nothing was sent\.$/, () => "你在钱包中取消了。未发送任何交易。"],
  [/^You cancelled in your wallet\. We checked Solana and it did not go through\. Nothing was sent, safe to retry\.$/, () => "你在钱包中取消了。我们已检查 Solana，交易没有成功。未发送任何交易，可以安全重试。"],
  [/^You cancelled in your wallet\. We are still checking Solana in case it went through; you can retry in about a minute\.$/, () => "你在钱包中取消了。我们仍在检查 Solana，以防交易已经成功；大约一分钟后可以重试。"],
  [/^This request expired\.$/, () => "此请求已过期。"],
  [/^We couldn't confirm whether the previous request went through\. Check Solscan before trying again\.$/, () => "无法确认上一个请求是否成功。请先在 Solscan 上查看，再重试。"],
  [/^Preparing the transaction timed out\. Nothing was sent; try again\.$/, () => "准备交易超时。未发送任何交易，请重试。"],
  [/^The transaction could not be completed\.$/, () => "交易未能完成。"],
  [/^The terms changed, so nothing was prepared\.$/, () => "条款已更新，因此未准备任何交易。"],
  [/^Wallet returned an error\. Checking Solana…$/, () => "钱包返回了错误。正在检查 Solana…"],
  [/^Waiting for the previous request to expire…$/, () => "正在等待上一个请求过期…"],
  [/^An earlier run stopped part-way: (?:step 1|steps 1–(\d+))(?: of (\d+))? (?:was|were) sent to Solana, but step (\d+)(?: of \d+)? was never sent\. Check the steps on Solscan and the position, then run it again to finish\.$/,
    (done, of, step) => `上一次操作中途停止：${done ? `第 1–${done} 步` : "第 1 步"}${of ? `（共 ${of} 步）` : ""}已发送到 Solana，但第 ${step} 步从未发送。请在 Solscan 上查看各步骤和仓位，然后再次运行以完成。`],
  // Raydium (legacy) open: status line, blocked reasons and quote notes.
  [/^Step (\d)\/2 · (.+)$/s, (step, rest) => `第 ${step}/2 步 · ${zhReason(rest)}`],
  [/^Preparing SOL swap…$/, () => "正在准备 SOL 兑换…"],
  [/^Sign the SOL swap in your wallet…$/, () => "请在钱包中签署 SOL 兑换…"],
  [/^Your wallet returned an error\. Checking Solana in case the swap went through…$/, () => "你的钱包返回了错误。正在检查 Solana，以防兑换已经成功…"],
  [/^Sending SOL swap…$/, () => "正在发送 SOL 兑换…"],
  [/^Waiting for the swap to confirm…$/, () => "正在等待兑换确认…"],
  [/^Preparing open position…$/, () => "正在准备开仓…"],
  [/^Sign the open position in your wallet…$/, () => "请在钱包中签署开仓…"],
  [/^Your wallet returned an error\. Checking Solana in case it went through…$/, () => "你的钱包返回了错误。正在检查 Solana，以防交易已经成功…"],
  [/^Sending open position…$/, () => "正在发送开仓…"],
  [/^Preparing latest transaction…$/, () => "正在准备最新交易…"],
  [/^Confirm in your wallet…$/, () => "请在钱包中确认…"],
  [/^Your wallet returned an error\. Checking Solana in case it went through; please wait…$/, () => "你的钱包返回了错误。正在检查 Solana，以防交易已经成功；请稍候…"],
  [/^Sending transaction…$/, () => "正在发送交易…"],
  [/^Waiting for on-chain confirmation…$/, () => "正在等待链上确认…"],
  [/^A safety check stopped it on-chain, so nothing changed except the network fee\.$/, () => "链上安全检查阻止了这笔交易，因此除网络费外没有任何变化。"],
  [/^It expired before Solana included it, so nothing changed\.$/, () => "交易在被 Solana 收录前已过期，因此没有任何变化。"],
  [/^Position opened$/, () => "已开仓"],
  [/^Fetching quote…$/, () => "正在获取报价…"],
  [/^Ready to sign$/, () => "可以签名"],
  [/^Connect a wallet to create a position$/, () => "连接钱包后即可开仓"],
  [/^No eligible SOL, USDC, USDT, or pool token in this wallet$/, () => "此钱包中没有可用的 SOL、USDC、USDT 或池内代币"],
  [/^Open-position input must be SOL, USDC, USDT, or a token in this pool$/, () => "开仓存入资产必须是 SOL、USDC、USDT，或此流动性池中的一种代币"],
  [/^Selected asset is not eligible$/, () => "所选资产不可用"],
  [/^Check the original SOL swap before opening again$/, () => "再次开仓前请先检查原 SOL 兑换"],
  [/^Checking the original open-position transaction before opening again$/, () => "再次开仓前正在检查原开仓交易"],
  [/^Enter an amount to get a quote$/, () => "输入数量以获取报价"],
  [/^Waiting for quote…$/, () => "正在等待报价…"],
  [/^Quote expired, refreshing…$/, () => "报价已过期，正在刷新…"],
  [/^Enter a custom min and max price \(B per 1 A\)$/, () => "请输入自定义的最低价和最高价（每 1 A 对应的 B）"],
  [/^SOL deposits are temporarily unavailable — please use another token\.$/, () => "暂时无法存入 SOL，请使用其他代币。"],
  [/^SOL can't be used to open this pool yet\. Use hSOL, USDC, or wrapped SOL already in your wallet\.$/, () => "暂时不能用 SOL 开这个流动性池的仓位。请使用钱包中已有的 hSOL、USDC 或 wrapped SOL。"],
  [/^Small amounts in a narrow range may not settle\. Try Standard or Wide\.$/, () => "小额资金放在窄区间可能无法成交。试试 Standard 或 Wide。"],
  [/^This range initializes tick array\(s\), costing about ([\d.]+) SOL that is not refunded when you close the position\.$/, (sol) => `此区间需要初始化 tick array，约花费 ${sol} SOL，平仓时不会退还。`],
  [/^This tick range has no protocol position yet; opening pays extra one-time rent that is not returned to you\.$/, () => "此 tick 区间还没有 protocol position；开仓需要额外支付一次性账户租金，不会退还给你。"],
  // Robinhood Chain wallet and preview messages. The engine's preview notes arrive in zh-Hant (open-constants.ts); zh-Hans words them here.
  [/^價格剛變動，已重新報價，請再確認一次$/, () => "价格刚变动，已重新报价，请再确认一次"],
  [/^約 (.+?)% 無法放進區間，會在同一筆交易退回你的錢包$/, (x) => `约 ${x}% 无法放进区间，会在同一笔交易退回你的钱包`],
  [/^Wallet signing is currently disabled here\. No signing or send request was made\.$/, () => "这里目前停用钱包签名。没有发出任何签名或发送请求。"],
  [/^You rejected the request in your wallet\. Nothing was sent\.$/, () => "你在钱包中拒绝了请求。未发送任何交易。"],
  [/^The wallet request outcome is unknown\. Check your wallet activity before opening again; do not resend\.$/, () => "钱包请求的结果未知。再次开仓前请先查看钱包活动；不要重复发送。"],
  [/^Unable to verify Robinhood Chain transaction history\. Restore browser storage and check your wallet activity before opening again\.$/, () => "无法核实 Robinhood Chain 交易记录。再次开仓前请恢复浏览器存储并查看钱包活动。"],
  [/^No EVM wallet found\. Install MetaMask to continue\.$/, () => "未找到 EVM 钱包。请安装 MetaMask 后继续。"],
  [/^Enter a valid amount$/, () => "请输入有效数量"],
  [/^This pool's on-chain price is not available yet\.$/, () => "此流动性池的链上价格暂时不可用。"],
  [/^Preview failed$/, () => "预览失败"],
  [/^Wallet connection failed$/, () => "钱包连接失败"],
  [/^Wallet or form changed; preview again\.$/, () => "钱包或表单已变化，请重新预览。"],
  [/^Wallet or form changed; transaction not sent\.$/, () => "钱包或表单已变化，交易未发送。"],
  [/^Wallet or pool changed\. Reconnect and preview again\.$/, () => "钱包或流动性池已变化。请重新连接并预览。"],
  [/^Approval reverted on chain\. Preview again\.$/, () => "授权在链上被回滚。请重新预览。"],
  [/^Approval not confirmed yet\. Check the explorer, then preview again\.$/, () => "授权尚未确认。请先查看区块浏览器，再重新预览。"],
  [/^Not confirmed after 2 minutes\. Check the explorer before trying again; do not resend\.$/, () => "2 分钟后仍未确认。重试前请先查看区块浏览器；不要重复发送。"],
  [/^The transaction reverted on chain\. Re-quoting…$/, () => "交易在链上被回滚。正在重新报价…"],
];

function zhReason(english: string): string {
  for (const [pattern, word] of ZH_REASONS) {
    const match = pattern.exec(english);
    if (match) return word(...match.slice(1).map((group) => group ?? ""));
  }
  // The engine's preset-cap and degraded-data reasons share the pools-card wording.
  return english;
}

const ZH_CENTER: Record<string, string> = {
  "Center range on the fair price": "以合理价格为区间中心",
  "Center range on the current pool price": "以当前池内价格为区间中心",
  "Center range on the official stake rate": "以官方质押汇率为区间中心",
};
const ZH_UNAVAILABLE: Record<RangeAprUnavailableReason, string> = {
  "invalid-range": "请输入有效的价格区间",
  "range-outside-window": "区间超出了分析的价格范围",
  "no-price": "池内价格不可用",
  "no-capital": "池子价值不可用",
  "thin-liquidity": "该区间内流动性过少，无法估算手续费",
  "degraded-data": "近期价格历史暂时不可用，因此不显示估算。请稍后再试",
};
const ZH_SWAP_NOUN: Record<string, string> = { "into the pool tokens": "兑换成池内代币的部分", "": "兑换的部分" };
const ZH_RHC_STEPS: Record<"approve" | "sign" | "execute", [string, string]> = {
  approve: ["允许此代币使用 Permit2（仅一次）", "Uniswap 的标准设置：对 Permit2 合约的无限额授权，每种代币只需一次。每次开仓仍需单独签署精确数量的签名。"],
  sign: ["签署 Permit2 许可", "仅针对这笔存入的链下签名，30 分钟内有效，只能由 Uniswap Universal Router 使用。不需要 gas。"],
  execute: ["确认交易", "一笔 Universal Router 交易：兑换所需部分、开仓（NFT 发给你）并退回剩余部分。"],
};
const ZH_RANGE_STATUS: Record<string, string> = { inside: "区间内", above: "高于区间", below: "低于区间" };

const ZH_HANS: OpenCopy = {
  reason: (english) => withOpenNextStepZh(zhReason(english), english),
  chrome: { title: "开仓", closeCreate: "关闭开仓", close: "关闭", waitUntilSent: "请等待交易发送", risks: "确认前请阅读风险说明" },
  form: { inputAsset: "存入资产", selectToken: "选择代币", amount: "数量", max: "最大", connectWallet: "连接钱包", center: (pool) => ZH_CENTER[centerRangeLabel(pool)] ?? centerRangeLabel(pool), notSupportedYet: "暂不支持", quickPicks: "小额示例" },
  picker: {
    priceRange: "价格区间（每 1 A 对应的 B）", presetsAria: "价格区间预设", estimating: "正在估算…",
    estimateError: "暂时无法估算。不影响开仓。", enterMinMax: "输入最低价和最高价以查看估算。",
    unavailable: (reason) => ZH_UNAVAILABLE[reason],
    inRange: (pct, preview, deposit) => `近期约 ${pct}% 的交易量发生在此区间内。${preview ? "预览按" : "按"}约 ${deposit} 的存入估算；假设价格一直在区间内。`,
    lowConfidence: "可信度低：近期交易稀少或不连续，仅供粗略参考。",
    bestExplainer: (resolved, deposit) => `此流动性池的 Best 是 ${resolved}：过去 7 天各候选区间中估算手续费 APR 最高的一个${deposit ? `（按约 ${deposit} 的存入）` : ""}。不是预测。`,
    otherRanges: "其他区间", aprLabel: "估算手续费 APR · 不是预测", about: (label) => `关于 ${label}`,
    caveat: "这是估算，不是预测。依据该池最近 7 个完整日的交易量和每个价格档位当前的流动性。假设交易量和价格与近期相似，且只计算价格在区间内时的手续费；未计无常损失和成本。按你输入的数量估算（未输入时约 $100）；存入越多，自己分到的手续费比例越被摊薄，费率也越低。区间越窄，每美元收取的手续费越多，但也越快超出区间。",
    best: BEST_LABEL,
    bestHelp: "此流动性池过去 7 天估算手续费 APR 最高的区间（Micro、Tight、Standard 或 Wide；相同时取较宽的区间），按你输入的数量计算。不是预测。APR 越高通常意味着区间越窄，超出区间的风险也越高。",
    feeAprLink: "手续费 APR", findingBest: "正在寻找最佳区间…", custom: "自定义", minMax: "最低–最高",
    minPrice: "最低价", maxPrice: "最高价", min: "最低", max: "最高",
    presetHelp: (english) => (english.startsWith("The narrowest candidate")
      ? "最窄的候选区间：以当前价格为中心的固定区间，向下 2 个 tick 间距步长、向上 2 个（共 4 步宽）。步长是该池的 tick 间距，因此在细间距的池子里极窄，在粗间距的池子里较宽。"
      : english),
    band: (english) => english.replace(/^±(\d+) steps$/, "±$1 步"),
    sameAssetPrice: (market, premium) => `市场价 ${market} · 1:1 · ${premium}`,
    strategyLabels: {
      "market-centered": "市场为中心",
      "fair-centered": "1:1 为中心",
      "cover-both": "覆盖两者",
    },
    strategyExplain: {
      "market-centered": "跟随交易量所在位置",
      "fair-centered": "假设市场收敛到 1:1",
      "cover-both": "覆盖两个价格并留有缓冲",
    },
  },
  modal: {
    explainer: "选择钱包资产和价格区间。我们会按需兑换成池内代币，然后创建新的 LP 仓位。",
    solRefused: "不能用 SOL 开仓。请使用列出的代币之一。",
    noRangeFits: "此流动性池没有能放进一个仓位的区间，因此暂时无法开仓。",
    loadingRanges: "正在加载此流动性池的区间…", gettingQuote: "正在获取报价…",
    range: (lower, upper, units, unit) => `区间：${lower} – ${upper}（${units} 个 ${unit}）`,
    statusTitle: "“区间内”表示当前池内价格在你选择的区间内，仓位可以收取交易手续费。价格超出区间时，仓位停止收取交易手续费。",
    status: (side) => (side && ZH_RANGE_STATUS[side] ? `状态：${ZH_RANGE_STATUS[side]}` : null),
    rangeStatus: (side) => (side && ZH_RANGE_STATUS[side]) || null,
    feeLine: (rule, swapNoun) => {
      if (rule.kind === "none") return "不收平台费。";
      const percent = `${(rule as { bps: number }).bps / 100}%`;
      if (rule.kind === "swap-input-bps") return `仅对我们${ZH_SWAP_NOUN[swapNoun] ?? "兑换的部分"}收取 ${percent} 平台费，其余部分不收费。`;
      if (rule.kind === "swap-output-bps") return `仅对兑换得到的代币收取 ${percent} 平台费。`;
      return `对领取的手续费收取 ${percent} 平台费。`;
    },
    feeAbout: (amount, symbol) => `本次开仓约 ${amount} ${symbol}。`,
    networkFee: "网络费由你的钱包设定。",
    solReserve: "除账户租金外，请多留一些 SOL。你的钱包可能会为每一步加收优先费（通常约 0.001–0.002 SOL），这部分也需要从你的 SOL 中支付。",
    approveSteps: (steps) => `你的钱包会依次请你批准 ${steps} 笔交易。`,
    solShort: (need, have, missing) => `SOL 不足：本次开仓约需 ${need} SOL（账户租金、网络费、临时兑换账户和少量预留），你的钱包有 ${have} SOL。请再添加约 ${missing} SOL 后开仓。`,
    decimals: (decimals) => `请输入最多 ${decimals} 位小数的数量。`, aboveZero: "请输入大于零的数量。",
    notEnough: (symbol, have) => `${symbol} 不足：你的钱包有 ${have}。请降低数量或添加更多 ${symbol}。`,
    addSolShortfall: (have) => `SOL 不足：本次追加需预留 0.01 SOL 以及手续费，你的钱包有 ${have} SOL。`,
    success: "已开仓。可以在“我的仓位”中查看。", step: (step, of) => `第 ${step} 步（共 ${of} 步）`, create: "开仓",
    rent: (english) => {
      let match = /^Position rent: about ([\d.]+) SOL, refunded when you close the position\.$/.exec(english);
      if (match) return `仓位账户租金：约 ${match[1]} SOL，平仓时退还。`;
      match = /^New token-account rent: about ([\d.]+) SOL\. Stays in your token account; refundable only if you close that account\.$/.exec(english);
      if (match) return `新代币账户租金：约 ${match[1]} SOL。留在你的代币账户中；只有关闭该账户时才能退还。`;
      match = /^Shared account rent: about ([\d.]+) SOL, not refunded\.$/.exec(english);
      if (match) return `共享账户租金：约 ${match[1]} SOL，不退还。`;
      match = /^Opening sets aside about ([\d.]+) SOL as position rent\. You get it back when you fully withdraw\.( Tick-array storage added for your range is shared with the pool and is not returned\.)?$/.exec(english);
      if (match) {
        const base = `开仓会预留约 ${match[1]} SOL 作为仓位账户租金。全部提取时退还给你。`;
        return match[2] ? `${base}为你的区间增加的 tick 数组存储与流动性池共享，不会退还。` : base;
      }
      match = /^This also creates your (.+) token accounts? in your wallet: about ([\d.]+) SOL rent, which comes back if you close (?:that account|them)\.$/.exec(english);
      if (match) return `这还会在你的钱包中创建 ${match[1]!.split(" and ").join(" 和 ")} 代币账户：约 ${match[2]} SOL 账户租金，关闭账户后退还。`;
      return english;
    },
  },
  tx: {
    preparing: "正在准备交易…", wallet: "请在钱包中确认…", confirming: "正在 Solana 上确认…",
    secondsLeft: (seconds) => `约剩 ${seconds} 秒。`, solscan: "在 Solscan 上查看", tryAgain: "重试", stepOnSolscan: (step) => `在 Solscan 上查看第 ${step} 步`, dismiss: "关闭提示",
  },
  raydium: {
    explainer: "选择钱包资产和价格区间。我们会按需兑换成池内代币，然后在一笔交易中创建新的 LP 仓位并添加流动性。",
    assetPlaceholder: "选择 SOL、USDC、USDT 或池内代币",
    field: (label) => ZH_FIELD[label]?.[0] ?? label, help: (label) => ZH_FIELD[label]?.[1] ?? RAYDIUM_FIELD_HELP[label] ?? "",
    totalCostHelp: (pct, symbol) => `预估往返成本：约 ${pct}%（假设你开仓后立即提取，并兑换回 ${symbol}）。这个保守估算包含兑换手续费、价格影响和滑点容差。它不会阻止签名。`,
    feesDetails: "费用和详情", upfront: (amount) => `预付约 ${amount}`, secondsLeft: (seconds) => `剩余 ${seconds} 秒`, expired: "已过期",
    upfrontNote: "预付成本包括可退还的账户押金、一次性账户设置和预估网络费。这些与你的投入资金分开计算。报价每 3 秒刷新一次。USDC 价值使用 Jupiter 当前的 SOL/USDC 参考价，每分钟刷新一次。网络费和账户租金以 SOL 支付。协议费为你存入代币的 10 bps，仅对兑换的部分在 Jupiter 兑换中收取。",
    fetching: "正在从 Jupiter 获取最优价格",
    solTwoStep: "存入 SOL 需要两次钱包批准：1/2 把你的 SOL 兑换成池内代币，2/2 用兑换得到的数量开仓。兑换和开仓都包含 10 bps 协议费。",
    pendingSwap: (label) => `你的钱包已经有第 1/2 步（你刚完成的 SOL 兑换）得到的 ${label}。要用它开仓吗？`,
    pendingSwapNote: (until) => `第 2/2 步会存入正好这个数量，并包含 10 bps 协议费。修改数量和存入资产对它无效；你仍然可以修改区间。有效期至 ${until}。`,
    continue2: "继续（2/2）", dismiss: "关闭提示", viewSwap: "在 Solscan 上查看兑换",
    freshQuote: "正在获取新报价…", tryAgain: "重试", keepOpen: "交易发送前请不要关闭此窗口。", refresh: "刷新报价",
    viewOriginal: "在 Solscan 上查看原交易", checkStatus: "检查交易状态",
    unconfirmedSwap: "你的 SOL 兑换仍需确认。开另一个仓位前请先检查。", viewOriginalSwap: "在 Solscan 上查看原兑换",
    checkingSwap: "正在检查原兑换…", recheckSwap: "重新检查原 SOL 兑换",
    opened: "已开仓", solscan: "在 Solscan 上查看", openInPositions: (suffix) => `在仓位中打开${suffix}`, createAnother: "再开一个仓位",
    submit: (pending, twoStep) => (pending ? "继续开仓（2/2）" : twoStep ? "开仓（2 步）" : "开仓"), ineligible: "不可用",
  },
  rhc: {
    subtitle: "Robinhood Chain",
    explainer: "一笔 Uniswap v4 交易：兑换所需部分、开仓并退回剩余部分。MetaMask 请你签名前，每一步都会先模拟。平仓在“我的仓位”中进行，不收 SoFinance 费用。",
    closeAria: "关闭 Robinhood Chain 开仓", switching: "正在切换…", switchNetwork: "切换到 Robinhood Chain",
    checkingWallet: "正在检查你的 EVM 钱包…", wrongNetwork: "网络不对",
    wrongNetworkBody: (address, purpose) => `你的 EVM 钱包${address ? `（${address}）` : ""}在其他网络上。请切换到 Robinhood Chain 以${({ "open this position": "开这个仓位", "close this position": "平这个仓位" } as Record<string, string>)[purpose] ?? purpose}。`,
    panelAria: "开一个 Robinhood Chain 仓位", stepsAria: "钱包步骤", signInWallet: "在钱包中签名", confirmInWallet: "在钱包中确认",
    stepLabel: (id) => ZH_RHC_STEPS[id], stepProgress: (index, total) => `第 ${index}/${total} 步`,
    deposit: (amount, symbol) => `存入 ${amount} ${symbol}`,
    swap: (input, inSymbol, out, outSymbol, min, slippageBps, crossed) => `兑换 ${input} ${inSymbol} → ≈${out} ${outSymbol}（最少 ${min} ${outSymbol}，滑点 ${slippageBps} bps）${crossed ? `，跨越 ${crossed} 个 tick` : ""}`,
    noSwap: (symbol) => `无需兑换：区间在 ${symbol} 一侧，因此不收费。`,
    fee: (amount, symbol) => `SoFinance 费用为兑换所得的 0.10%：${amount} ${symbol}`,
    simulated: (block, used, gas) => `已在 Robinhood Chain 区块 ${block} 模拟；gas ${used ? "用量" : "上限"} ${gas}。`,
    bilingual: false,
    txLabel: (kind) => (kind === "approve" ? "授权" : "开仓交易"),
    txStatus: (status) => ({ pending: "等待确认…", success: "已确认", reverted: "已回滚", timeout: "2 分钟后仍未确认；请查看区块浏览器" })[status],
    positionNft: (id) => ` · 仓位 NFT #${id}`,
    delisted: "此流动性池已下架；无法开仓。", checkOriginal: "再次开仓前，请先查看原来的 Robinhood Chain 交易。", checkOriginalButton: "查看原交易",
    rangeMoved: (to, lower, upper, prevLower, prevUpper) => `链上 tick 已移动到 ${to}。区间现在是 ${lower} 到 ${upper}（原为 ${prevLower}–${prevUpper}）。确认后预览这个区间。`,
    confirmRange: "确认新区间", rangeLabel: "价格区间（最少 ±10 个 tick）", ticks: (ticks) => `±${ticks} 个 tick`,
    estimate7d: "7 天估算显示在流动性池卡片上。", preview: "预览开仓（模拟）",
  },
};

export const OPEN_COPY: Readonly<Record<Locale, OpenCopy>> = { en: EN, "zh-hans": ZH_HANS };

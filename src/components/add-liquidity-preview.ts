import { formatAmount } from "@sofinance/engine/amount";
import { sentenceBalanceLabel } from "@/lib/position-label";
import type { DexAddUi } from "@/lib/dex/client";

const money = (value: string, decimals: number, digits = 6) => formatAmount(value, decimals, digits);

export type AddPreviewRow =
  | { kind: "divider" }
  | { kind: "row"; title: string; value: string; emphasize?: boolean };

export type AddPreviewModel = {
  /** "estimating" renders the spinner line; any other string is the status sentence. */
  status: "estimating" | string;
  costNote?: string | null;
  rows?: AddPreviewRow[] | null;
  footnote?: string | null;
};

type QuoteLike = {
  requested: string;
  inputDecimals: number;
  feeBps?: number;
  feeAmount?: string;
  spendA: string;
  minOutA?: string;
  decimalsA?: number;
  spendB: string;
  minOutB?: string;
  decimalsB?: number;
  liquidity?: string | null;
  expiresAt: number;
};

type ResultLike = {
  expiresAt?: number;
  simulatedSolDebitLamports?: string | null;
} | null;

const EMPTY_STATUS = "Auto-calculate after selecting position and asset, entering amount";

/**
 * The selected (Raydium) quote, drawn as preview rows. Copy matches the panel this replaced.
 * Slippage text comes from the descriptor (`fixedSwapSlippage`), not a DEX id.
 */
export function raydiumAddPreview(input: {
  calculating: boolean;
  quote: QuoteLike | null;
  fresh: boolean;
  now: number;
  result: ResultLike;
  totalCostPercent: string | null;
  inputLabel: string;
  poolA: string;
  poolB: string;
  slippage: DexAddUi["fixedSwapSlippage"] | null | undefined;
}): AddPreviewModel {
  const { calculating, quote, fresh, now, result, totalCostPercent, inputLabel, poolA, poolB, slippage } = input;
  if (calculating) return { status: "estimating" };
  if (!quote) return { status: EMPTY_STATUS };
  const seconds = Math.max(0, Math.ceil(((result?.expiresAt ?? quote.expiresAt) - now) / 1000));
  const rows: AddPreviewRow[] = [
    { kind: "row", title: "Input limit", value: `${money(quote.requested, quote.inputDecimals)} ${inputLabel}` },
  ];
  if ((quote.feeBps ?? 0) > 0 && quote.feeAmount !== undefined) {
    rows.push({ kind: "row", title: `Protocol fee (${((quote.feeBps ?? 0) / 100).toFixed(2)}%)`, value: `${money(quote.feeAmount, quote.inputDecimals)} ${inputLabel}` });
  }
  rows.push(
    { kind: "divider" },
    { kind: "row", title: `Swap to ${poolA} · minOut`, value: quote.spendA === "0" ? "no swap needed" : money(quote.minOutA ?? "0", quote.decimalsA ?? 0) },
    { kind: "row", title: `Swap to ${poolB} · minOut`, value: quote.spendB === "0" ? "no swap needed" : money(quote.minOutB ?? "0", quote.decimalsB ?? 0) },
    { kind: "row", title: "Estimated liquidity added", value: quote.liquidity || "—" },
    { kind: "divider" },
  );
  if (totalCostPercent !== null) rows.push({ kind: "row", title: "Total cost", value: `~${totalCostPercent}%`, emphasize: true });
  if (slippage) rows.push({ kind: "row", title: slippage.title, value: slippage.value });
  rows.push({
    kind: "row", title: "Simulated SOL total debit",
    value: result?.simulatedSolDebitLamports ? `${money(result.simulatedSolDebitLamports, 9, 9)} SOL(including input and possible rent)` : "Checked when you add liquidity",
  });
  return {
    status: fresh ? `Preview valid for approximately ${seconds} seconds` : "Preview expired, updating",
    costNote: totalCostPercent !== null
      ? "Total cost uses the conservative swap outputs (liquidity added plus the price-tolerance reserve left in your wallet), estimates immediate swap back to original input asset; not actual sale, also does not represent dollar value."
      : null,
    rows,
    footnote: totalCostPercent !== null
      ? `Estimated round-trip cost: about ${totalCostPercent}% (assuming you add liquidity, immediately withdraw, and swap back to ${sentenceBalanceLabel(inputLabel)}). This conservative estimate includes swap fees, price impact, and slippage tolerance. It does not block signing. Network fees and account rent are separate. This value is not a promise of execution or future value.`
      : null,
  };
}

/** Registry Add preview from the amount the user typed and the descriptor's fixed slippage. No invented swap outputs. */
export function registryAddPreview(input: {
  pending: boolean;
  amountLabel: string | null;
  slippage: DexAddUi["fixedSwapSlippage"] | null | undefined;
}): AddPreviewModel {
  if (!input.amountLabel) return { status: EMPTY_STATUS };
  const rows: AddPreviewRow[] = [
    { kind: "row", title: "Input limit", value: input.amountLabel },
  ];
  if (input.slippage) {
    rows.push({ kind: "divider" }, { kind: "row", title: input.slippage.title, value: input.slippage.value });
  }
  rows.push({ kind: "divider" }, { kind: "row", title: "Swap outputs", value: "Checked when you add liquidity" });
  return {
    status: input.pending ? "estimating" : "Preview ready. Final checks run when you add liquidity.",
    rows,
  };
}

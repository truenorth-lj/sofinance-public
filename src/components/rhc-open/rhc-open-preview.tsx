import type { OpenFlowResult, RhcPoolView } from "@/lib/dex/evm-client";
import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";
import { rhcOpenClient } from "./rhc-open-client";
import { formatRhcAmount as fmt, rhcOpenPreviewView } from "./rhc-open-model";

const { RETRY_CONFIRM_TEXT } = rhcOpenClient.steps;

/** The simulated plan: deposit, swap and fee, leftover refund note and the simulated block / gas. */
export function OpenPreview({ result, pool }: { result: OpenFlowResult; pool: RhcPoolView }) {
  const locale = useLocale();
  const copy = OPEN_COPY[locale].rhc;
  if (result.state === "failed") return <div role="alert" className="mt-4 rounded-xl border border-red-400/40 p-3 text-sm text-red-200">{OPEN_COPY[locale].reason(result.message)}</div>;
  const { plan, tokenIn: tin, tokenOut: tout, gas, simulatedOnly } = rhcOpenPreviewView(result, pool);
  return <div className="mt-4 space-y-2 rounded-xl border border-white/12 p-3 text-sm text-cream/90" data-testid="open-preview">
    {result.state === "confirm_again"
      ? <p role="status" className="rounded-lg border border-amber-300/40 p-2 text-amber-100" data-testid="retry-notice">{OPEN_COPY[locale].reason(RETRY_CONFIRM_TEXT.zh)}{copy.bilingual ? <><br />{RETRY_CONFIRM_TEXT.en}</> : null}</p>
      : null}
    <p>{copy.deposit(fmt(plan.amountIn, tin.decimals), tin.symbol)}</p>
    {plan.kind === "swap"
      ? <p>{copy.swap(fmt(plan.swapIn, tin.decimals), tin.symbol, fmt(plan.quoteOut, tout.decimals), tout.symbol, fmt(plan.minOut, tout.decimals), plan.slippageBps, plan.ticksCrossed.length)}</p>
      : <p>{copy.noSwap(tin.symbol)}</p>}
    {plan.kind === "swap" ? <p>{copy.fee(fmt(plan.fee, tout.decimals), tout.symbol)}</p> : null}
    <p data-testid="leftover-note">{OPEN_COPY[locale].reason(result.leftover.message.zh)}{copy.bilingual ? <><br /><span className="text-cream/70">{result.leftover.message.en}</span></> : null}</p>
    <p className="text-xs text-smoke">{copy.simulated(String(plan.blockNumber), simulatedOnly, Number(gas).toLocaleString("en-US"))}</p>
  </div>;
}

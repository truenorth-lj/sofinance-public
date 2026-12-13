import { LoaderCircle } from "lucide-react";
import { formatAmount } from "@sofinance/engine/amount";
import type { DexDescriptor } from "@/lib/dex/client";
import { OPEN_COPY } from "@/lib/open-copy";
import { feeCopyFor, TxStatus } from "../../unified-positions/registry-tools";
import { NETWORK_FEE_COPY, priceText, SOL_RESERVE_COPY, solShortCopy } from "./registry-open-model";
import type { RegistryOpenState } from "./use-registry-open";

/**
 * The notes under the open form: why the ranges could not be loaded (or that they are loading), the cost box (quote
 * status, range, rent, fee, network fee and SOL reserve, steps, and every reason Open is blocked) and the tx status.
 */
export function RegistryOpenNotes({ descriptor, state }: { descriptor: DexDescriptor; state: RegistryOpenState }) {
  const { copy, rangesError, payload, current, quoted, rent, token, steps, sol, balances, blocked, tooSmall, tx, walletNote, evmError } = state;
  const evm = descriptor.meta.evmChainId !== undefined;
  return <>
    {rangesError ? <p role="alert" data-testid="registry-open-ranges-error" className="mt-4 text-sm text-cream/80">{copy.reason(rangesError)}</p> : null}
    {!rangesError && !payload ? <p role="status" className="mt-4 flex items-center gap-2 text-sm text-cream/80"><LoaderCircle aria-hidden="true" className="size-4 animate-spin" />{copy.modal.loadingRanges}</p> : null}
    <div className="mt-5 space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-xs text-cream/80" data-testid="registry-open-costs">
      {current && !current.value && !current.error ? <p role="status" className="flex items-center gap-2"><LoaderCircle aria-hidden="true" className="size-4 animate-spin" />{copy.modal.gettingQuote}</p> : null}
      {current?.error ? <p role="alert">{copy.reason(current.error)}</p> : null}
      {quoted ? <p>{copy.modal.range(priceText(quoted.range.lowerPrice), priceText(quoted.range.upperPrice), quoted.range.units, descriptor.meta.rangeUnit)}</p> : null}
      {quoted?.rangeSide ? <p data-testid="registry-open-range-status" title={copy.modal.statusTitle}>{copy.modal.status(quoted.rangeSide)}</p> : null}
      {rent.lines.length ? rent.lines.map((line) => <p key={line}>{copy.modal.rent(line)}</p>) : descriptor.meta.rent ? <p>{copy.modal.rent(descriptor.meta.rent.disclosure)}</p> : null}
      <p>{copy === OPEN_COPY.en ? feeCopyFor(descriptor, "open", "into the pool tokens") : copy.modal.feeLine(descriptor.meta.feePolicy.open, "into the pool tokens")}{quoted && token && /^\d+$/.test(quoted.platformFeeRaw) && quoted.platformFeeRaw !== "0" ? copy.modal.feeAbout(formatAmount(quoted.platformFeeRaw, token.decimals), String(token.symbol)) : ""}</p>
      {evm ? null : <p>{copy === OPEN_COPY.en ? `${NETWORK_FEE_COPY} ${SOL_RESERVE_COPY}` : `${copy.modal.networkFee}${copy.modal.solReserve}`}</p>}
      {steps > 1 ? <p>{copy.modal.approveSteps(steps)}</p> : null}
      {!evm && sol.solUnknown ? <p role="alert" data-testid="registry-open-sol-unknown">{copy.reason(sol.solUnknown)}</p> : null}
      {!evm && sol.solShort ? <p role="alert" data-testid="registry-open-sol-short">{solShortCopy(sol.solNeed + sol.solDeposit, balances!.sol!, copy)}</p> : null}
      {evmError ? <p role="alert">{copy.reason(evmError)}</p> : null}
      {blocked ? <p role="alert" data-testid="registry-open-blocked">{copy.reason(blocked)}</p> : null}
      {tooSmall ? <p role="alert" data-testid="registry-open-too-small">{copy.reason(tooSmall)}</p> : null}
    </div>
    <TxStatus tx={tx} walletNote={walletNote} successText={copy.modal.success} />
  </>;
}

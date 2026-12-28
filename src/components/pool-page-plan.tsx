"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { OPEN_RANGE_UI_PRESETS, type OpenRangePreset } from "@sofinance/engine/open-range-presets";
import { homepageWallet, useHomepageWallet } from "@/components/homepage-wallet";
import { RangePresetPicker } from "@/components/range-apr/range-preset-picker";
import { usePoolRangeApr } from "@/components/range-apr/use-pool-range-apr";
import type { RangeAprProtocol } from "@/components/range-apr/pool-range-apr-client";
import { useDebouncedValue } from "@/components/use-debounced-value";
import { cn } from "@/lib/cn";
import { useLocale } from "@/i18n/locale-context";
import { poolsCopy, type PoolsCopy } from "@/lib/pools-copy";
import type { PublicPoolPageModel } from "@/lib/public-pool-pages";
import { appendPoolPreviewParams, EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { buildCalculatePath } from "@/lib/public-urls";
import { openAction } from "@/lib/unified-pools/open-action";
import { poolSupportsCalculator } from "@/lib/unified-pools/plan-support";

const pill =
  "inline-flex h-11 min-h-11 items-center justify-center rounded-full px-4 text-sm font-semibold outline-none focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]";
const calcPill = cn(pill, "border border-white/30 text-cream transition-colors hover:border-cream");
const connectPill = cn(pill, "bg-lemon text-ink transition-colors hover:bg-[#fff27f]");

const AMOUNT_PRESETS = ["10", "50", "100"] as const;
const DEFAULT_PREVIEW_AMOUNT = "100";

function parseUsdAmount(text: string): number | null {
  const amount = Number(text.trim().replace(/,/g, ""));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function presetLabel(value: string): string {
  return `$${Number(value).toLocaleString("en-US")}`;
}

/** Hint + Connect, shown only when no wallet is connected. */
function PoolPagePreviewConnect({ hint, connectLabel }: { hint: string; connectLabel: string }) {
  return (
    <div className="flex flex-col gap-2" data-testid="pool-page-preview-connect">
      <p className="text-sm leading-6 text-cream/80" data-testid="pool-page-preview-hint">{hint}</p>
      <button type="button" onClick={() => homepageWallet.requestConnect()} className={connectPill}>
        {connectLabel}
      </button>
    </div>
  );
}

function PoolPagePlanDialog({
  model, copy, connected, preview, onClose,
}: {
  model: PublicPoolPageModel;
  copy: PoolsCopy;
  connected: boolean;
  preview: PoolPreviewParams;
  onClose: () => void;
}) {
  const rangeApr = usePoolRangeApr(model.pool.poolAddress, undefined, model.pool.protocol as RangeAprProtocol);
  const [amountText, setAmountText] = useState(preview.amount ?? DEFAULT_PREVIEW_AMOUNT);
  const [rangePreset, setRangePreset] = useState<OpenRangePreset>(preview.preset ?? "standard");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const liveCapitalUsd = parseUsdAmount(amountText);
  const capitalUsd = useDebouncedValue(liveCapitalUsd, 400);
  const closeRef = useRef<HTMLButtonElement>(null);
  const action = openAction(model.pool);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" data-testid="pool-page-plan-dialog">
      <button type="button" tabIndex={-1} aria-label={copy.preview.close} onClick={onClose} className="absolute inset-0 bg-black/70" />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={copy.preview.dialog(model.pairLabel)}
        className="relative max-h-[100dvh] w-full overflow-y-auto rounded-t-2xl border border-white/10 bg-char p-4 text-cream sm:max-w-lg sm:rounded-2xl sm:p-6"
      >
        <button
          ref={closeRef}
          type="button"
          aria-label={copy.preview.close}
          onClick={onClose}
          className="absolute right-3 top-3 z-10 rounded-lg p-2 text-cream/70 outline-none hover:bg-white/5 hover:text-cream focus-visible:shadow-[0_0_0_2px_var(--color-cream)]"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
        <h2 className="pr-10 text-lg font-semibold tracking-[-0.02em]">{copy.preview.dialog(model.pairLabel)}</h2>
        <div className="mt-4">
          <label className="block text-xs text-smoke" htmlFor="pool-page-plan-amount">{copy.preview.amountUsd}</label>
          <input
            id="pool-page-plan-amount"
            data-testid="pool-page-plan-amount"
            className="mt-1 w-full rounded-2xl border border-white/20 bg-white/[0.06] px-3 py-2 text-base text-cream sm:text-sm"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            inputMode="decimal"
            placeholder="100"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {AMOUNT_PRESETS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setAmountText(value)}
                className="rounded-md bg-white/[0.08] px-2 py-0.5 text-[12px] font-medium text-cream/80 outline-none hover:bg-white/15 focus-visible:shadow-[0_0_0_2px_var(--color-lilac)]"
              >
                {presetLabel(value)}
              </button>
            ))}
          </div>
        </div>
        <RangePresetPicker
          presets={OPEN_RANGE_UI_PRESETS}
          selected={rangePreset}
          onSelect={setRangePreset}
          minPrice={minPrice}
          maxPrice={maxPrice}
          onMinPrice={setMinPrice}
          onMaxPrice={setMaxPrice}
          apr={rangeApr}
          quotedRange={null}
          capitalUsd={capitalUsd}
          // Presets only: custom min–max stays in the open-position flow, which varies by venue.
          showCustom={false}
        />
        <div className="mt-4 flex flex-col gap-3">
          {connected ? null : <PoolPagePreviewConnect hint={copy.preview.hint} connectLabel={copy.preview.connectWallet} />}
          {action.kind === "link" ? (
            <Link
              href={appendPoolPreviewParams(action.href, preview)}
              className={connected ? connectPill : calcPill}
              aria-label={copy.open.openPositionIn(model.pairLabel)}
            >
              {copy.open.openPosition}
            </Link>
          ) : null}
        </div>
      </section>
    </div>
  );
}

/**
 * Public pool page actions: the existing Open control (passed in, unchanged) and Calculate, which opens
 * an in-page range + fee-estimate preview that works without a wallet. Opening a position still uses
 * the existing `/pools?openPool=` link.
 */
export function PoolPagePlan({ model, preview = EMPTY_POOL_PREVIEW, autoOpen = false, onPreviewClosed, children }: {
  model: PublicPoolPageModel;
  preview?: PoolPreviewParams;
  /** Zero-position post-connect: expand the in-page preview once. */
  autoOpen?: boolean;
  onPreviewClosed?: () => void;
  children: ReactNode;
}) {
  const copy = poolsCopy(useLocale());
  const showCalculate = poolSupportsCalculator(model.pool);
  const [open, setOpen] = useState(false);
  const [autoOpened, setAutoOpened] = useState(false);
  const connected = Boolean(useHomepageWallet().address);

  // Open once when the parent confirms a zero-position wallet. Render-time so the dialog is not delayed
  // behind an effect, matching the Portfolio `?view=performance` one-shot open.
  if (autoOpen && !autoOpened && showCalculate) {
    setAutoOpened(true);
    setOpen(true);
  }

  const closePreview = () => {
    setOpen(false);
    onPreviewClosed?.();
  };

  const onCalculateClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(true);
  };

  return (
    <>
      {children}
      {showCalculate && (
        <Link
          href={appendPoolPreviewParams(buildCalculatePath(model.pool.poolAddress), preview)}
          className={calcPill}
          aria-label={copy.card.calculateFor(model.pairLabel)}
          onClick={onCalculateClick}
        >
          {copy.card.calculate}
        </Link>
      )}
      {open && showCalculate ? (
        <PoolPagePlanDialog model={model} copy={copy} connected={connected} preview={preview} onClose={closePreview} />
      ) : null}
      {showCalculate ? <PoolPageInlinePreview model={model} copy={copy} preview={preview} /> : null}
    </>
  );
}

/** Default $100 preview on the pool page so a visitor sees a live range/fee estimate before opening Calculate. */
function PoolPageInlinePreview({ model, copy, preview }: { model: PublicPoolPageModel; copy: PoolsCopy; preview: PoolPreviewParams }) {
  const rangeApr = usePoolRangeApr(model.pool.poolAddress, undefined, model.pool.protocol as RangeAprProtocol);
  const [amountText, setAmountText] = useState(preview.amount ?? DEFAULT_PREVIEW_AMOUNT);
  const [rangePreset, setRangePreset] = useState<OpenRangePreset>(preview.preset ?? "standard");
  const liveCapitalUsd = parseUsdAmount(amountText);
  const capitalUsd = useDebouncedValue(liveCapitalUsd, 400);
  return (
    <section className="mt-4 w-full basis-full rounded-[28px] border border-white/12 bg-char p-4 text-cream sm:p-6" data-testid="pool-page-inline-preview">
      <h2 className="text-lg font-semibold tracking-[-0.02em]">{copy.preview.dialog(model.pairLabel)}</h2>
      <p className="mt-2 text-sm leading-6 text-cream/80">{copy.preview.hint}</p>
      <div className="mt-4">
        <label className="block text-xs text-smoke" htmlFor="pool-page-inline-amount">{copy.preview.amountUsd}</label>
        <input
          id="pool-page-inline-amount"
          data-testid="pool-page-inline-amount"
          className="mt-1 w-full rounded-2xl border border-white/20 bg-white/[0.06] px-3 py-2 text-base text-cream sm:text-sm"
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          inputMode="decimal"
          placeholder="100"
        />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {AMOUNT_PRESETS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setAmountText(value)}
              className="rounded-md bg-white/[0.08] px-2 py-0.5 text-[12px] font-medium text-cream/80 outline-none hover:bg-white/15 focus-visible:shadow-[0_0_0_2px_var(--color-lilac)]"
            >
              {presetLabel(value)}
            </button>
          ))}
        </div>
      </div>
      <RangePresetPicker
        presets={OPEN_RANGE_UI_PRESETS}
        selected={rangePreset}
        onSelect={setRangePreset}
        minPrice=""
        maxPrice=""
        onMinPrice={() => {}}
        onMaxPrice={() => {}}
        apr={rangeApr}
        quotedRange={null}
        capitalUsd={capitalUsd}
        showCustom={false}
      />
    </section>
  );
}

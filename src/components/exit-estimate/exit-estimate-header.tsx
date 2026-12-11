const pillButton =
  "inline-flex h-10 items-center justify-center rounded-full px-4 text-[13px] font-semibold outline-none transition-colors focus-visible:shadow-[0_0_0_2px_var(--color-cream)] disabled:cursor-not-allowed disabled:opacity-40";

/** Card title plus the Preview / Recalculate button and, while a request runs, Cancel. */
export function ExitEstimateHeader({
  showButton,
  busy,
  waitingText,
  manualButton,
  onRun,
  onCancel,
}: {
  showButton: boolean;
  busy: boolean;
  waitingText: boolean;
  manualButton: boolean;
  onRun: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="max-w-xl">
        <h3 className="text-base font-semibold text-cream">Exit estimates</h3>
        <p className="mt-2 text-xs leading-relaxed text-smoke">Estimate USDC and SOL received if you exit now.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {showButton && (
          <button
            type="button"
            disabled={busy || waitingText}
            onClick={onRun}
            className={`${pillButton} bg-lemon text-ink hover:bg-[#fff27f]`}
          >
            {busy ? "Simulating exit…" : waitingText ? "Waiting for position accounts…" : manualButton ? "Preview exit: USDC + SOL" : "Recalculate estimate"}
          </button>
        )}
        {busy && (
          <button
            type="button"
            onClick={onCancel}
            className="h-10 rounded-full px-3 text-[13px] text-smoke outline-none transition-colors hover:text-cream focus-visible:text-cream"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

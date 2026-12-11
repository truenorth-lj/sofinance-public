import Decimal from "decimal.js";
import { oversizedExit, type Exit } from "./exit-estimate-model";

const eyebrow = "font-data text-[10px] uppercase tracking-[0.14em] text-smoke";

/** The simulated exit: status line, recovered USDC + SOL, technical details and the split-asset note. */
export function ExitEstimateResult({ exit, expired }: { exit: Exit; expired: boolean }) {
  return (
    <div className="mt-6" aria-label="Split-asset exit result">
      {(expired || exit.status !== "verified-preview") && <p className={`mt-2 text-sm font-medium ${expired || oversizedExit(exit) ? "text-lemon" : "text-cream"}`}>
        {expired
          ? "Exit estimate expired. Run it again."
          : oversizedExit(exit)
            ? `This exit cannot fit in one Solana transaction (${exit.bytes ?? "unknown"} bytes; limit 1232). Withdraw-to-wallet USDC and SOL legs still work as separate vectors.`
            : "Exit data incomplete or partial"}
      </p>}
      {exit.recoveryUSDCAtomic && exit.recoverySOLLamports && (
        <>
          <p className={`mt-4 ${eyebrow}`}>
            {exit.status === "verified-preview"
              ? "Simulated recovery"
              : "Partial simulated balance change (assets remain)"}
          </p>
          <p
            className={`mt-1 text-[clamp(1.4rem,2.4vw,2rem)] font-semibold leading-tight tracking-[-0.03em] tabular-nums ${expired ? "text-smoke line-through" : "text-cream"}`}
          >
            {new Decimal(exit.recoveryUSDCAtomic).div(1e6).toFixed(6)} USDC +{" "}
            {new Decimal(exit.recoverySOLLamports).div(1e9).toFixed(9)} SOL
          </p>
        </>
      )}
      {/* Lamports and transaction-size readouts fold away (LJ 11/14 phase-1 nit); the text itself is unchanged. */}
      <details data-testid="exit-estimate-technical" className="mt-3 border-t border-white/10 pt-3 text-xs leading-relaxed text-smoke">
        <summary className="cursor-pointer font-semibold">Technical details</summary>
        {exit.recoveryUSDCAtomic && exit.recoverySOLLamports && <p className="mt-2">
          Network and priority fee {exit.networkAndPriorityLamports ?? "unknown"} lamports, already reflected
          in the SOL change and not deducted again. Swap fees and price impact are already reflected in the
          simulated USDC received.
        </p>}
        <p className="mt-2">
          Read {exit.observedAt ?? "at an unknown time"} · valid until {exit.localExpiresAt ?? "unknown"} (local
          conservative refresh window) · {exit.bytes ?? "unknown"} bytes
        </p>
      </details>
      <p className="mt-2 text-xs leading-relaxed text-smoke">
        SOL keeps its price exposure. This is a split-asset recovery, not all-USDC cash. A read-only simulation
        cannot be signed or sent.
      </p>
      {(exit.error || exit.reason) && <p className="mt-2 text-xs text-lemon">{exit.error || exit.reason}</p>}
    </div>
  );
}

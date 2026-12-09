"use client";

import { AlertTriangle, Info, XCircle } from "lucide-react";
import { useLocale } from "@/i18n/locale-context";
import type { HealthFinding } from "@/lib/position-health/assess";
import {
  healthActionLabel,
  healthHintText,
  historicalCoverageHint,
  suggestedRangeHint,
  suggestionBasisHint,
} from "@/lib/position-health/hint-copy";

export type PositionHealthHintProps = {
  finding: HealthFinding;
  /** Optional display callback. The portfolio does not pass one, so nothing here sends a transaction. */
  onAction?: () => void;
  /** Compact mode: badge style like existing "In range"/"Out of range". */
  compact?: boolean;
};

/**
 * Display a position health finding as a compact badge or expanded hint.
 * Styled to match the existing portfolio design (cream/ink palette, mono labels).
 * Copy comes from the positionHealth catalog (en and zh-hans).
 */
export function PositionHealthHint({ finding, onAction, compact = false }: PositionHealthHintProps) {
  const locale = useLocale();
  const { type, severity, suggestedRange } = finding;
  const sentence = healthHintText(locale, finding);
  const suggestion = suggestedRange
    ? suggestedRangeHint(locale, suggestedRange.priceLower, suggestedRange.priceUpper)
    : null;
  const coverage = suggestedRange?.historicalCoverage;
  const coverageLine = suggestion && typeof coverage === "number" && Number.isFinite(coverage)
    ? historicalCoverageHint(locale, coverage * 100, suggestedRange?.historyDays ?? 30)
    : null;
  const basisLine = suggestion && suggestedRange ? suggestionBasisHint(locale, suggestedRange) : null;

  if (compact) {
    return (
      <span
        className="inline-flex max-w-full items-start gap-1 rounded-2xl border border-white/15 px-2 py-0.5 text-[11px] leading-snug text-smoke"
        data-testid="position-health-hint-compact"
        data-severity={severity}
        data-type={type}
      >
        {severity === "critical" && <XCircle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />}
        {severity === "warning" && <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />}
        {severity === "info" && <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />}
        <span className="min-w-0">
          <span>{sentence}</span>
          {suggestion && (
            <span className="mt-0.5 block" data-testid="position-health-suggested-range">{suggestion}</span>
          )}
          {basisLine && <span className="block text-smoke" data-testid="position-health-suggested-basis">{basisLine}</span>}
          {coverageLine && <span className="block text-smoke">{coverageLine}</span>}
        </span>
      </span>
    );
  }

  return (
    <div
      className="rounded-lg border border-white/15 bg-char/50 p-3 text-xs"
      data-testid="position-health-hint"
      data-severity={severity}
      data-type={type}
    >
      <div className="flex items-start gap-2">
        <div className="shrink-0 pt-0.5">
          {severity === "critical" && <XCircle className="size-4 text-cream/60" aria-hidden="true" />}
          {severity === "warning" && <AlertTriangle className="size-4 text-cream/60" aria-hidden="true" />}
          {severity === "info" && <Info className="size-4 text-cream/60" aria-hidden="true" />}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium text-cream/90">{sentence}</p>
          {suggestion && <p className="text-smoke" data-testid="position-health-suggested-range">{suggestion}</p>}
          {basisLine && <p className="text-smoke" data-testid="position-health-suggested-basis">{basisLine}</p>}
          {coverageLine && <p className="text-smoke">{coverageLine}</p>}
        </div>
        {onAction && (
          <button
            type="button"
            onClick={onAction}
            className="shrink-0 rounded-full border border-white/25 px-3 py-1.5 text-xs font-semibold text-cream transition-colors hover:border-white/50"
            data-testid="position-health-action"
          >
            {healthActionLabel(locale, type)}
          </button>
        )}
      </div>
    </div>
  );
}

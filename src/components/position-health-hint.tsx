"use client";

import { AlertTriangle, Info, XCircle } from "lucide-react";
import type { HealthFinding } from "@/lib/position-health/assess";

export type PositionHealthHintProps = {
  finding: HealthFinding;
  /** Optional action handler (e.g. open rebalance modal with suggested range). */
  onAction?: () => void;
  /** Compact mode: badge style like existing "In range"/"Out of range". */
  compact?: boolean;
};

/**
 * Display a position health finding as a compact badge or expanded hint.
 * Styled to match the existing portfolio design (cream/ink palette, mono labels).
 */
export function PositionHealthHint({ finding, onAction, compact = false }: PositionHealthHintProps) {
  const { type, severity, reason, action, suggestedRange } = finding;

  if (compact) {
    // Match the existing RangeBadge styling: rounded-full border border-white/15 text-smoke
    return (
      <span
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-white/15 px-2 py-0.5 text-[11px] text-smoke"
        data-testid="position-health-hint-compact"
        data-severity={severity}
        data-type={type}
      >
        {severity === "critical" && <XCircle className="size-3" aria-hidden="true" />}
        {severity === "warning" && <AlertTriangle className="size-3" aria-hidden="true" />}
        {severity === "info" && <Info className="size-3" aria-hidden="true" />}
        <span className="truncate">{formatReasonCompact(finding)}</span>
      </span>
    );
  }

  // Expanded hint with cream text on char background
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
          <p className="font-medium text-cream/90">{reason}</p>
          {suggestedRange && (
            <p className="text-smoke">
              Suggested range: {formatPrice(suggestedRange.priceLower)}–
              {formatPrice(suggestedRange.priceUpper)}
              {suggestedRange.historicalCoverage !== undefined &&
                ` (estimated ${(suggestedRange.historicalCoverage * 100).toFixed(0)}% coverage)`}
            </p>
          )}
          {action && !onAction && <p className="text-smoke">{action}</p>}
        </div>
        {onAction && (
          <button
            type="button"
            onClick={onAction}
            className="shrink-0 rounded-full border border-white/25 px-3 py-1.5 text-xs font-semibold text-cream transition-colors hover:border-white/50"
            data-testid="position-health-action"
          >
            {getActionLabel(type)}
          </button>
        )}
      </div>
    </div>
  );
}

function getActionLabel(type: string): string {
  if (type.startsWith("out-of-range") || type.startsWith("near-edge") || type === "narrow-coverage") {
    return "Rebalance";
  }
  if (type === "better-pool") {
    return "View";
  }
  return "Learn more";
}

function formatPct(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? `${value.toFixed(1)}%` : "";
}

function formatPrice(price: number): string {
  if (!Number.isFinite(price)) return "";
  if (price >= 10) return price.toFixed(2);
  if (price >= 1) return price.toFixed(4);
  if (price >= 0.001) return price.toFixed(5);
  return price.toFixed(8);
}

function formatReasonCompact(finding: HealthFinding): string {
  const { type, context } = finding;

  switch (type) {
    case "out-of-range-above":
    case "out-of-range-below":
      return `Out of range: ${formatPrice(context?.marketPrice as number)}`;
    case "near-edge-above":
      return `Near upper edge (${formatPct(context?.distancePct)})`;
    case "near-edge-below":
      return `Near lower edge (${formatPct(context?.distancePct)})`;
    case "narrow-coverage":
      return `${((context?.coverage as number) * 100).toFixed(0)}% coverage`;
    case "dead-pool":
      return "Low activity";
    case "better-pool":
      return "Higher fees available";
    default:
      return finding.reason;
  }
}

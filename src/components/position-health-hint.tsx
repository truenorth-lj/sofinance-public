"use client";

import { AlertTriangle, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import type { HealthFinding, HealthSeverity } from "@/lib/position-health/assess";

export type PositionHealthHintProps = {
  finding: HealthFinding;
  /** Optional action handler (e.g. open rebalance modal with suggested range). */
  onAction?: () => void;
  /** Compact mode: single line with icon only. */
  compact?: boolean;
};

/**
 * Display a position health finding as a compact hint.
 * Shows the most critical issue with optional action button.
 */
export function PositionHealthHint({ finding, onAction, compact = false }: PositionHealthHintProps) {
  const { type, severity, reason, action, suggestedRange } = finding;

  const icon = getHealthIcon(severity);
  const bgColor = getHealthBgColor(severity);
  const textColor = getHealthTextColor(severity);
  const borderColor = getHealthBorderColor(severity);

  if (compact) {
    return (
      <div
        className={cn(
          "flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px]",
          bgColor,
          borderColor,
          textColor,
        )}
        data-testid="position-health-hint-compact"
        data-severity={severity}
        data-type={type}
      >
        {icon}
        <span className="truncate">{formatReasonCompact(finding)}</span>
      </div>
    );
  }

  return (
    <div
      className={cn("rounded-lg border p-3 text-xs", bgColor, borderColor)}
      data-testid="position-health-hint"
      data-severity={severity}
      data-type={type}
    >
      <div className="flex items-start gap-2">
        <div className="shrink-0 pt-0.5">{icon}</div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className={cn("font-medium", textColor)}>{reason}</p>
          {suggestedRange && (
            <p className="text-smoke">
              Suggested range: {formatPrice(suggestedRange.priceLower)}–
              {formatPrice(suggestedRange.priceUpper)}
              {suggestedRange.historicalCoverage !== undefined &&
                ` (would cover ${(suggestedRange.historicalCoverage * 100).toFixed(0)}% of recent prices)`}
            </p>
          )}
          {action && !onAction && <p className="text-smoke">{action}</p>}
        </div>
        {onAction && (
          <button
            type="button"
            onClick={onAction}
            className="shrink-0 rounded-md border border-white/25 px-2.5 py-1 text-xs font-semibold text-cream transition-colors hover:border-white/50"
            data-testid="position-health-action"
          >
            {getActionLabel(type)}
          </button>
        )}
      </div>
    </div>
  );
}

function getHealthIcon(severity: HealthSeverity) {
  switch (severity) {
    case "critical":
      return <XCircle className="size-4 text-red-400" aria-hidden="true" />;
    case "warning":
      return <AlertTriangle className="size-4 text-amber-400" aria-hidden="true" />;
    case "info":
      return <Info className="size-4 text-blue-400" aria-hidden="true" />;
  }
}

function getHealthBgColor(severity: HealthSeverity): string {
  switch (severity) {
    case "critical":
      return "bg-red-500/10";
    case "warning":
      return "bg-amber-500/10";
    case "info":
      return "bg-blue-500/10";
  }
}

function getHealthTextColor(severity: HealthSeverity): string {
  switch (severity) {
    case "critical":
      return "text-red-200";
    case "warning":
      return "text-amber-200";
    case "info":
      return "text-blue-200";
  }
}

function getHealthBorderColor(severity: HealthSeverity): string {
  switch (severity) {
    case "critical":
      return "border-red-500/30";
    case "warning":
      return "border-amber-500/30";
    case "info":
      return "border-blue-500/30";
  }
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

function formatPrice(price: number): string {
  // Format price with appropriate precision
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
      return `Near upper edge (${(context?.distanceBps as number).toFixed(1)} bps)`;
    case "near-edge-below":
      return `Near lower edge (${(context?.distanceBps as number).toFixed(1)} bps)`;
    case "narrow-coverage":
      return `${((context?.coverage as number) * 100).toFixed(0)}% coverage`;
    case "dead-pool":
      return "Low activity";
    case "better-pool":
      return `${finding.alternativePool?.protocol} has better yield`;
    default:
      return finding.reason;
  }
}

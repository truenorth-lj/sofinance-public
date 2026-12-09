"use client";

import { useMemo } from "react";
import { formatUsd } from "@/lib/format/usd";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { shortAddress } from "@/lib/format/address";
import { chromeMessages } from "@/i18n/chrome";
import { useLocale } from "@/i18n/locale-context";

export type ClosedPositionRow = {
  key: string;
  pair: string;
  venue: string;
  positionId: string;
  opened: string | null;
  closed: string | null;
  finalValue: number | null;
  feesCollected: number | null;
};

/**
 * Extract closed position data from a unified position with its cumulative fees.
 * This is a placeholder - the actual implementation will need to access position history.
 */
export function formatClosedDate(iso: string | null): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
}

/** A closed row that is no longer in wallet discovery. Pair symbols come from the history read. */
export function closedRowFromStored(input: {
  key: string;
  venueLabel: string;
  positionMint: string;
  symbolA: string | null;
  symbolB: string | null;
  mintA: string;
  mintB: string;
  openedAt: string | null;
  closedAt: string | null;
  lifetimeFeesUsd: number | null;
}): ClosedPositionRow {
  const left = input.symbolA ?? shortAddress(input.mintA);
  const right = input.symbolB ?? shortAddress(input.mintB);
  return {
    key: input.key,
    pair: `${left} / ${right}`,
    venue: input.venueLabel,
    positionId: shortAddress(input.positionMint),
    opened: formatClosedDate(input.openedAt),
    closed: formatClosedDate(input.closedAt),
    finalValue: null,
    feesCollected: input.lifetimeFeesUsd,
  };
}

export function extractClosedPositionData(
  position: UnifiedPosition,
  cumulativeFeesUsd: number | null,
): ClosedPositionRow {
  const pair = `${position.tokenA.symbol ?? shortAddress(position.tokenA.id)} / ${position.tokenB.symbol ?? shortAddress(position.tokenB.id)}`;
  const venueMap: Record<string, string> = {
    "raydium-clmm": "Raydium CLMM",
    "meteora-dlmm": "Meteora DLMM",
    "orca-whirlpool": "Orca Whirlpool",
    "byreal-clmm": "Byreal CLMM",
  };
  const venue = venueMap[position.source] ?? position.source;

  return {
    key: position.key,
    pair,
    venue,
    positionId: shortAddress(position.nativeId),
    opened: null, // TODO: Extract from position history
    closed: null, // TODO: Extract from position history
    finalValue: position.valueUsd ?? null,
    feesCollected: cumulativeFeesUsd,
  };
}

export function ClosedPositionsSection({
  rows,
  includedKeys,
  onToggle,
}: {
  rows: readonly ClosedPositionRow[];
  includedKeys: ReadonlySet<string>;
  onToggle: (key: string) => void; // Accept any string key
}) {
  const t = chromeMessages(useLocale()).portfolio;

  const sortedRows = useMemo(() => {
    // Sort by closed date (newest first), then by fees collected (highest first)
    return [...rows].sort((a, b) => {
      if (a.closed && b.closed) {
        return b.closed.localeCompare(a.closed);
      }
      if (a.closed) return -1;
      if (b.closed) return 1;
      return (b.feesCollected ?? 0) - (a.feesCollected ?? 0);
    });
  }, [rows]);

  if (rows.length === 0) {
    return null; // Hide section when there are no closed positions
  }

  return (
    <section
      aria-label={t.closedPositions}
      data-testid="closed-positions-section"
      className="mt-6"
    >
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-sm font-semibold text-cream">{t.closedPositions}</h2>
        <p className="text-xs text-smoke">{t.closedPositionsNote}</p>
      </div>

      {/* Desktop table */}
      <div className="hidden lg:block">
        <div className="overflow-hidden rounded-xl border border-white/10 bg-char">
          <table className="w-full">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.02]">
                <th className="px-4 py-3 text-left text-xs font-semibold text-smoke">
                  {t.includeInStats}
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-smoke">
                  {t.pair}
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-smoke">
                  {t.venue}
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-smoke">
                  {t.positionId}
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-smoke">
                  {t.opened}
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-smoke">
                  {t.closed}
                </th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-smoke">
                  {t.finalValue}
                </th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-smoke">
                  {t.feesCollected}
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row) => (
                <tr
                  key={row.key}
                  data-testid="closed-position-row"
                  data-position-key={row.key}
                  className="border-b border-white/5 last:border-0 transition-colors hover:bg-white/[0.02]"
                >
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={includedKeys.has(row.key)}
                      onChange={() => onToggle(row.key)}
                      data-testid="closed-position-checkbox"
                      className="h-4 w-4 cursor-pointer rounded border-white/25 bg-transparent text-lemon focus:ring-2 focus:ring-lemon focus:ring-offset-0"
                      aria-label={`${t.includeInStats}: ${row.pair}`}
                    />
                  </td>
                  <td className="px-4 py-3 text-sm text-cream">{row.pair}</td>
                  <td className="px-4 py-3 text-sm text-cream/90">{row.venue}</td>
                  <td className="px-4 py-3 font-mono text-xs text-smoke">
                    {row.positionId}
                  </td>
                  <td className="px-4 py-3 text-xs text-smoke">
                    {row.opened ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-smoke">
                    {row.closed ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-sm text-cream/90">
                    {formatUsd(row.finalValue)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-sm text-cream">
                    {formatUsd(row.feesCollected)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile cards */}
      <div className="space-y-2 lg:hidden">
        {sortedRows.map((row) => (
          <div
            key={row.key}
            data-testid="closed-position-card"
            data-position-key={row.key}
            className="rounded-xl border border-white/10 bg-char p-4"
          >
            <div className="mb-3 flex items-start justify-between">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-cream">{row.pair}</p>
                <p className="mt-0.5 text-xs text-smoke">
                  {row.venue} · {row.positionId}
                </p>
              </div>
              <label className="ml-3 flex shrink-0 items-center gap-2 text-xs text-smoke">
                <input
                  type="checkbox"
                  checked={includedKeys.has(row.key)}
                  onChange={() => onToggle(row.key)}
                  data-testid="closed-position-checkbox"
                  className="h-4 w-4 cursor-pointer rounded border-white/25 bg-transparent text-lemon focus:ring-2 focus:ring-lemon focus:ring-offset-0"
                  aria-label={`${t.includeInStats}: ${row.pair}`}
                />
                <span>{t.includeInStats}</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              {row.opened && (
                <>
                  <span className="text-smoke">{t.opened}</span>
                  <span className="text-right text-cream/90">{row.opened}</span>
                </>
              )}
              {row.closed && (
                <>
                  <span className="text-smoke">{t.closed}</span>
                  <span className="text-right text-cream/90">{row.closed}</span>
                </>
              )}
              {row.finalValue !== null && (
                <>
                  <span className="text-smoke">{t.finalValue}</span>
                  <span className="text-right tabular-nums text-cream/90">
                    {formatUsd(row.finalValue)}
                  </span>
                </>
              )}
              <span className="text-smoke">{t.feesCollected}</span>
              <span className="text-right tabular-nums text-cream">
                {formatUsd(row.feesCollected)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

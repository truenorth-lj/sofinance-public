import type { UnifiedPosition } from "@/lib/unified-positions/model";

export type RangeGrid = {
  tickCurrent?: number;
  tickSpacing?: number;
};

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function positive(value: number | undefined): number | undefined {
  return value !== undefined && value > 0 ? value : undefined;
}

/**
 * Tick and grid step for a suggested range, read from the position the client already has.
 * Raydium stores ticks on the range. Orca and Byreal store tickCurrent and tickSpacing on native.
 * Meteora stores the active bin and binStep; the tick model uses activeBinId * binStep.
 */
export function rangeGridFromPosition(position: UnifiedPosition): RangeGrid {
  const native = position.native && typeof position.native === "object"
    ? position.native as Record<string, unknown>
    : {};
  const binStep = positive(finite(native.binStep));
  const tickSpacing = positive(finite(native.tickSpacing)) ?? binStep;
  const fromRange = position.range.mode === "tick" ? position.range.currentTick ?? undefined : undefined;
  const activeBinId = finite(native.activeBinId);
  const fromBin = binStep !== undefined && activeBinId !== undefined ? activeBinId * binStep : undefined;
  const tickCurrent = fromRange ?? finite(native.tickCurrent) ?? fromBin;
  return {
    ...(tickCurrent !== undefined ? { tickCurrent } : {}),
    ...(tickSpacing !== undefined ? { tickSpacing } : {}),
  };
}

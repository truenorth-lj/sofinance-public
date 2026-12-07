import raw from "./fixtures/orca-live-range-apr.json";
import { estimateRangeApr } from "./range-apr";
import { toRangeAprInputs } from "./selection";
import type { PoolRangeAprPayload, RangeAprPresetId } from "./types";
import { payloadFixture } from "./payload.fixture";

/** Live Orca pools captured read-only on 2026-12-07 (see `fixtures/orca-live-range-apr.json`). */
export type OrcaLivePool = "hp53" | "jupsol" | "cbbtc1" | "cbbtc5";

type Captured = {
  poolId: string;
  pool: PoolRangeAprPayload["pool"];
  model: { currentSqrt: number; usdPerRawB: number; avgDailyVolumeUsd: number };
  firstTick: number;
  /** `[liquidity, volumeUsd]` per bin, ascending from `firstTick`. */
  bins: readonly (readonly [number, number])[];
  presets: readonly { id: string; tickLower: number; tickUpper: number; aprPctBefore: number }[];
};

function captured(key: OrcaLivePool): Captured {
  return raw.pools[key] as unknown as Captured;
}

/** Preset estimates as the model served them before the thin-liquidity guard (percent, $100). */
export function aprPctBefore(key: OrcaLivePool): Record<RangeAprPresetId, number> {
  return Object.fromEntries(captured(key).presets.map((preset) => [preset.id, preset.aprPctBefore])) as Record<RangeAprPresetId, number>;
}

/** The pool's payload with every preset re-estimated by the current model. */
export function orcaLivePayload(key: OrcaLivePool): PoolRangeAprPayload {
  const { pool, model, bins, firstTick, presets, poolId } = captured(key);
  const spacing = pool.tickSpacing;
  const shaped = {
    ...model,
    bins: bins.map(([liquidity, volumeUsd], index) => ({ tick: firstTick + index * spacing, liquidity, volumeUsd })),
  };
  const base = payloadFixture({ poolId, pool, model: shaped, referenceCapitalUsd: 100 });
  const inputs = toRangeAprInputs(base);
  return {
    ...base,
    presets: presets.map(({ id, tickLower, tickUpper }) => ({
      id: id as RangeAprPresetId, tickLower, tickUpper, priceLower: 0, priceUpper: 0,
      estimate: estimateRangeApr(inputs, { tickLower, tickUpper }),
    })),
  };
}

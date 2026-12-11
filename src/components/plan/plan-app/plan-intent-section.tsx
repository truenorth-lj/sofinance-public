"use client";

import type { PlanSetup } from "@/lib/lp-plan-intent";
import type { PlanPairOption } from "@/lib/lp-plan-selection";
import type { ExitAsset } from "@/lib/lp-intent";
import { shortAddress } from "@/lib/format/address";
import { IntentSentence, type IntentField } from "../intent-sentence";
import { PoolSelect } from "../pool-select";

const shortId = shortAddress;

/** The card with the "Plan a position" label, the pool picker (or the position it was opened for) and the intent sentence. */
export function PlanIntentSection({
  positionId,
  poolId,
  pair,
  pairRows,
  pairsLoading,
  onChoosePool,
  setup,
  exits,
  now,
  active,
  onActiveChange,
  onChange,
}: {
  positionId?: string;
  poolId?: string;
  pair?: string;
  pairRows: readonly PlanPairOption[];
  pairsLoading: boolean;
  onChoosePool: (poolId: string) => void;
  setup: PlanSetup;
  exits: readonly ExitAsset[];
  now: number | null;
  active: IntentField;
  onActiveChange: (field: IntentField) => void;
  onChange: (patch: Partial<PlanSetup>) => void;
}) {
  return (
    <section
      aria-labelledby="plan-heading"
      className="animate-rise rounded-[28px] bg-cream p-6 text-ink motion-reduce:animate-none sm:p-9 lg:col-span-12"
    >
      <div className="mb-7 flex flex-wrap items-center justify-between gap-2">
        <h1
          id="plan-heading"
          className="inline-flex h-6 items-center rounded-full border border-ink/70 px-2.5 font-data text-[10px] font-normal uppercase tracking-[0.14em]"
        >
          Plan a position
        </h1>
        {positionId && !poolId ? (
          <span className="font-data text-[10px] uppercase tracking-[0.14em] text-ink/60">
            Position <span className="normal-case">{shortId(positionId)}</span>
          </span>
        ) : (
          <PoolSelect
            poolId={poolId}
            pair={pair}
            options={pairRows}
            loading={pairsLoading}
            onChange={onChoosePool}
          />
        )}
      </div>
      <IntentSentence setup={setup} exits={exits} now={now} active={active} onActiveChange={onActiveChange} onChange={onChange} />
    </section>
  );
}

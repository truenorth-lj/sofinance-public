"use client";

import type { ExitAsset } from "@/lib/lp-intent";
import type { PlanSetup } from "@/lib/lp-plan-intent";
import { Editor, OptionCard } from "../plan-controls";
import { EXITS } from "./intent-sentence-model";

/** Editor of the exit asset: one card per exit the pool's DEX pays out. */
export function IntentExitAssetEditor({ setup, exits, onChange }: {
  setup: PlanSetup;
  exits: readonly ExitAsset[];
  onChange: (patch: Partial<PlanSetup>) => void;
}) {
  return (
      <Editor eyebrow="What you'd take back" note="Optional, and it does not change the projection.">
        <div role="radiogroup" aria-label="What you'd take back" className="mt-4 grid gap-3 sm:grid-cols-2">
          {exits.map((key) => (
            <OptionCard
              key={key}
              selected={setup.exitAsset === key}
              title={EXITS[key].title}
              detail={EXITS[key].detail}
              onSelect={() => onChange({ exitAsset: key })}
            />
          ))}
        </div>
      </Editor>
  );
}

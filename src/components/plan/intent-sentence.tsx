"use client";

import type { ExitAsset } from "@/lib/lp-intent";
import { percentOfAmount, type PlanSetup } from "@/lib/lp-plan-intent";
import type { IntentField } from "./plan-controls";
import { IntentAmountEditor } from "./intent-sentence/intent-amount-editor";
import { IntentDaysEditor } from "./intent-sentence/intent-days-editor";
import { IntentExitAssetEditor } from "./intent-sentence/intent-exit-asset-editor";
import { IntentLossAlertEditor } from "./intent-sentence/intent-loss-alert-editor";
import { IntentSentenceLines } from "./intent-sentence/intent-sentence-lines";

export type { IntentField } from "./plan-controls";

/**
 * "I'll put in [1,000 USDC] for [30 days]." with an optional second line for the loss alert and
 * exit asset, plus the editor for whichever pill is active.
 */
export function IntentSentence({
  setup,
  exits = ["usdc", "tokens"],
  now,
  active,
  onActiveChange,
  onChange,
}: {
  setup: PlanSetup;
  /** Exit choices the pool's DEX pays out (its `withdrawOutputs`); others are not offered. */
  exits?: readonly ExitAsset[];
  now: number | null;
  active: IntentField;
  onActiveChange: (field: IntentField) => void;
  onChange: (patch: Partial<PlanSetup>) => void;
}) {
  const lossPct = percentOfAmount(setup.lossAlert, setup.amount);

  return (
    <div>
      <IntentSentenceLines setup={setup} active={active} onActiveChange={onActiveChange} />

      <div id="plan-editor" key={active} className="mt-8 border-t border-ink/15 pt-6">
        {active === "amount" && <IntentAmountEditor setup={setup} onChange={onChange} />}

        {active === "days" && <IntentDaysEditor setup={setup} now={now} onChange={onChange} />}

        {active === "lossAlert" && <IntentLossAlertEditor setup={setup} lossPct={lossPct} onChange={onChange} />}

        {active === "exitAsset" && <IntentExitAssetEditor setup={setup} exits={exits} onChange={onChange} />}
      </div>
    </div>
  );
}

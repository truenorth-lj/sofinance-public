"use client";

import { parseUsdc } from "@/lib/lp-intent";
import { shareOfAmount, type PlanSetup } from "@/lib/lp-plan-intent";
import { formatAmount, formatPct } from "../format";
import { Editor, ValueField } from "../plan-controls";
import { Ruler } from "../ruler";
import { LOSS_PCT_STOPS } from "./intent-sentence-model";

/** Editor of the loss alert: a typed USDC value and a ruler in percent of the amount. */
export function IntentLossAlertEditor({ setup, lossPct, onChange }: {
  setup: PlanSetup;
  lossPct: number;
  onChange: (patch: Partial<PlanSetup>) => void;
}) {
  return (
      <Editor
        eyebrow="Loss that should get your attention"
        note={`${formatPct(lossPct)} of what you put in. Optional, and it does not change the projection. A line to act on, not a hard floor: gaps and thin liquidity can overshoot it.`}
      >
        <ValueField
          label="Loss alert, in USDC"
          prefix={"−"}
          unit="USDC"
          value={setup.lossAlert}
          display={formatAmount(setup.lossAlert)}
          parse={(text) => parseUsdc(text, setup.amount)}
          onCommit={(lossAlert) => onChange({ lossAlert })}
        />
        <Ruler
          label="Loss alert as a share of the amount"
          stops={LOSS_PCT_STOPS}
          majors={[1, 5, 10, 25, 50, 100]}
          value={lossPct}
          valueText={`${formatAmount(setup.lossAlert)} USDC, ${formatPct(lossPct)} of the amount`}
          onChange={(pct) => onChange({ lossAlert: shareOfAmount(setup.amount, pct) })}
          formatStop={(pct) => `${pct}%`}
          knobClassName="bg-coral"
        />
      </Editor>
  );
}

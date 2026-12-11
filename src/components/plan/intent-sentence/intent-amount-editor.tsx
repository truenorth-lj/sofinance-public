"use client";

import { parseUsdc } from "@/lib/lp-intent";
import type { PlanSetup } from "@/lib/lp-plan-intent";
import { formatAmount, formatCompact } from "../format";
import { Editor, ValueField } from "../plan-controls";
import { Ruler } from "../ruler";
import { AMOUNT_STOPS } from "./intent-sentence-model";

/** Editor of the "put in" amount: a typed value and a ruler. */
export function IntentAmountEditor({ setup, onChange }: { setup: PlanSetup; onChange: (patch: Partial<PlanSetup>) => void }) {
  return (
      <Editor
        eyebrow="What you'd put in"
        note="Sized in USDC for the analysis. Nothing is deposited or signed from this page."
      >
        <ValueField
          label="Amount to put in, in USDC"
          unit="USDC"
          value={setup.amount}
          display={formatAmount(setup.amount)}
          parse={(text) => parseUsdc(text)}
          onCommit={(amount) => onChange({ amount })}
        />
        <Ruler
          label="Amount to put in"
          stops={AMOUNT_STOPS}
          majors={[100, 1000, 10000, 100000]}
          value={Number(setup.amount)}
          valueText={`${formatAmount(setup.amount)} USDC`}
          onChange={(amount) => onChange({ amount: String(amount) })}
          formatStop={formatCompact}
          knobClassName="bg-lemon"
        />
      </Editor>
  );
}

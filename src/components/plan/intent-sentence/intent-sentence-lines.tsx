"use client";

import type { ReactNode } from "react";
import type { PlanSetup } from "@/lib/lp-plan-intent";
import { daysWord, formatAmount } from "../format";
import { Pill, type IntentField, type PillTone } from "../plan-controls";
import { EXITS } from "./intent-sentence-model";

/** The two sentence lines: amount and days, then the optional loss alert and exit asset, each value a pill that opens its editor. */
export function IntentSentenceLines({ setup, active, onActiveChange }: {
  setup: PlanSetup;
  active: IntentField;
  onActiveChange: (field: IntentField) => void;
}) {
  const pill = (field: IntentField, tone: PillTone, content: ReactNode) => (
    <Pill field={field} tone={tone} active={active === field} onSelect={onActiveChange}>
      {content}
    </Pill>
  );

  return (
    <>
      <p className="text-[clamp(1.8rem,3.7vw,3.05rem)] font-medium leading-[1.36] tracking-[-0.035em]">
        I&apos;ll put in {pill("amount", "lemon", `${formatAmount(setup.amount)} USDC`)} for{" "}
        {pill("days", "lilac", `${setup.days} ${daysWord(setup.days)}`)}.
      </p>
      <p className="mt-5 text-[clamp(1.05rem,1.7vw,1.4rem)] font-medium leading-[1.6] tracking-[-0.02em] text-ink/75">
        <span className="mr-2 font-data text-[10px] uppercase tracking-[0.14em] text-ink/50">Optional</span>
        Warn me if I&apos;m down {pill("lossAlert", "coral", `${formatAmount(setup.lossAlert)} USDC`)}, and exit to{" "}
        {pill("exitAsset", "white", EXITS[setup.exitAsset].label)}.
      </p>
    </>
  );
}

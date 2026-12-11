"use client";

import { parseDays } from "@/lib/lp-intent";
import type { PlanSetup } from "@/lib/lp-plan-intent";
import { daysWord, formatUtcDate } from "../format";
import { Editor, ValueField } from "../plan-controls";
import { Ruler } from "../ruler";
import { DAY_MS, DAY_STOPS } from "./intent-sentence-model";

/** Editor of how long the position stays in: a typed whole number of days and a ruler, with the planning end date. */
export function IntentDaysEditor({ setup, now, onChange }: {
  setup: PlanSetup;
  now: number | null;
  onChange: (patch: Partial<PlanSetup>) => void;
}) {
  return (
      <Editor
        eyebrow="How long it stays in"
        note={
          <>
            Type any whole number of days from 1 to 365, or slide.
            {now !== null ? <> Ends {formatUtcDate(now + setup.days * DAY_MS)} (UTC).</> : null} A planning
            horizon, not a lock-up or a promise of profit.
          </>
        }
      >
        <ValueField
          label="Days it stays in"
          unit={daysWord(setup.days)}
          value={String(setup.days)}
          display={String(setup.days)}
          parse={(text) => {
            const days = parseDays(text);
            return days === null ? null : String(days);
          }}
          onCommit={(value) => onChange({ days: Number(value) })}
        />
        <Ruler
          label="Days it stays in"
          stops={DAY_STOPS}
          majors={[7, 30, 90, 180, 365]}
          value={setup.days}
          valueText={`${setup.days} ${daysWord(setup.days)}`}
          onChange={(days) => onChange({ days })}
          formatStop={(days) => `${days}d`}
          knobClassName="bg-lilac"
        />
      </Editor>
  );
}

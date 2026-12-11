import { useState } from "react";
import { cn } from "@/lib/cn";
import { TVL_FILTER_PRESETS } from "@/lib/unified-pools/model";
import { usePoolsCopy } from "@/lib/use-pools-copy";
import { PillSelect, pillBase, pillOn } from "./pill-select";
import { customTvlValue, tvlPresetLabel, type TvlChoice } from "./unified-pools-panel-model";

/**
 * TVL filter: Any (default) / the presets / a custom minimum in USD. Applied before "Hide duplicate pools", so a small
 * pool never hides the bigger pool of its pair.
 */
export function TvlFilter({ onChange }: { onChange: (minTvl: number | null) => void }) {
  const [choice, setChoice] = useState<TvlChoice>("any");
  const [custom, setCustom] = useState("");
  const { toolbar: t } = usePoolsCopy();
  return <div className="flex items-center gap-2">
    <PillSelect<TvlChoice> label={t.minTvl} value={choice} testId="tvl-filter" active={choice !== "any"} onChange={(next) => {
      setChoice(next);
      onChange(next === "any" ? null : next === "custom" ? customTvlValue(custom) : Number(next));
    }} options={[
      { value: "any", label: t.tvlAny },
      ...TVL_FILTER_PRESETS.map((usd) => ({ value: `${usd}` as TvlChoice, label: t.tvlAtLeast(tvlPresetLabel(usd)) })),
      { value: "custom", label: t.tvlCustom },
    ]} />
    {choice === "custom" && <label className="relative inline-flex">
      <span className="sr-only">{t.tvlCustomSr}</span>
      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[13px] text-smoke" aria-hidden="true">≥ $</span>
      <input type="number" inputMode="numeric" min={0} step={1000} value={custom} placeholder="25000" data-testid="tvl-filter-custom"
        onChange={(event) => { setCustom(event.target.value); onChange(customTvlValue(event.target.value)); }}
        className={cn(pillBase, pillOn, "w-32 pl-10 pr-4 text-base placeholder:text-smoke/70 sm:text-[13px]")} />
    </label>}
  </div>;
}

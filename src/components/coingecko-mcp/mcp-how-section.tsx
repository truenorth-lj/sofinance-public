import { InkCard } from "@/components/ink";
import { STEPS, type McpT } from "./mcp-page-model";

export function McpHowSection({ t }: { t: McpT }) {
  return (
    <section aria-labelledby="mcp-how-title" data-testid="mcp-how" className="mt-3">
      <div className="px-1">
        <h2 id="mcp-how-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("howTitle")}</h2>
        <p className="mt-2 text-sm leading-6 text-smoke">{t("howLead")}</p>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <InkCard key={step.title} aria-labelledby={`mcp-step-${index + 1}`}>
            <p className="font-data text-[11px] uppercase tracking-[0.14em] text-lemon">0{index + 1}</p>
            <h3 id={`mcp-step-${index + 1}`} className="mt-3 text-[15px] font-semibold text-cream">{t(step.title)}</h3>
            <p className="mt-2 text-sm leading-6 text-cream/85">{t(step.body)}</p>
            {step.credit ? (
              <p className="mt-4 text-xs leading-5 text-smoke">{t("attribution")}</p>
            ) : null}
          </InkCard>
        ))}
      </div>
    </section>
  );
}

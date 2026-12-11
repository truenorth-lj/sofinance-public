import { InkCard } from "@/components/ink";
import type { McpT } from "./mcp-page-model";

export function McpWhyCard({ t }: { t: McpT }) {
  return (
    <InkCard className="mt-6" aria-labelledby="mcp-why-title">
      <h2 id="mcp-why-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("whyTitle")}</h2>
      <p className="mt-3 text-sm leading-7 text-cream/85">{t("whyBody")}</p>
    </InkCard>
  );
}

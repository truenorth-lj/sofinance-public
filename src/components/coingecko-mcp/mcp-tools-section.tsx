import { InkCard } from "@/components/ink";
import { COINGECKO_MCP_TOOL_GROUPS } from "@/lib/coingecko-mcp-intro";
import { groupLabel, type McpT } from "./mcp-page-model";

export function McpToolsSection({ t }: { t: McpT }) {
  return (
    <section aria-labelledby="mcp-tools-title" data-testid="mcp-tools" className="mt-3">
      <div className="px-1">
        <h2 id="mcp-tools-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("toolsTitle")}</h2>
        <p className="mt-2 text-sm leading-6 text-smoke">{t("toolsLead")}</p>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {COINGECKO_MCP_TOOL_GROUPS.map((group) => (
          <InkCard key={group.id} aria-labelledby={`mcp-tools-${group.id}`}>
            <h3 id={`mcp-tools-${group.id}`} className="text-[15px] font-semibold text-cream">{groupLabel(t, group.id)}</h3>
            <ul className="mt-3 flex flex-wrap gap-2">
              {group.tools.map((name) => (
                <li key={name}>
                  <code className="inline-block rounded-full border border-white/12 bg-white/[0.04] px-2.5 py-1 font-data text-[11px] leading-4 text-cream/90">
                    {name}
                  </code>
                </li>
              ))}
            </ul>
          </InkCard>
        ))}
      </div>
    </section>
  );
}

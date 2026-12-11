import { InkCard } from "@/components/ink";
import { COINGECKO_MCP_REPO_URL, HOSTED_MCP_CODE_URL } from "@/lib/coingecko-mcp-intro";
import { EXTERNAL_LINK_PROPS } from "@/lib/social-links";
import type { McpT } from "./mcp-page-model";

export function McpCodeCard({ t }: { t: McpT }) {
  return (
    <InkCard className="mt-3" aria-labelledby="mcp-code-title" data-testid="mcp-code">
      <h2 id="mcp-code-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("codeTitle")}</h2>
      <p className="mt-3 text-sm leading-7 text-cream/85">{t("codeLead")}</p>
      <ul className="mt-4 space-y-3 text-sm leading-6">
        <li>
          <p className="text-cream">{t("codeRwaLabel")}</p>
          <a href={COINGECKO_MCP_REPO_URL} {...EXTERNAL_LINK_PROPS} className="mt-1 inline-block break-all text-cream underline underline-offset-2">{COINGECKO_MCP_REPO_URL}</a>
        </li>
        <li>
          <p className="text-cream">{t("codeHostedLabel")}</p>
          <a href={HOSTED_MCP_CODE_URL} {...EXTERNAL_LINK_PROPS} className="mt-1 inline-block break-all text-cream underline underline-offset-2">{HOSTED_MCP_CODE_URL}</a>
        </li>
      </ul>
    </InkCard>
  );
}

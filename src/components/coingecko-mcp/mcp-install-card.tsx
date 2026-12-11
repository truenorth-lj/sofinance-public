import Link from "next/link";
import { CopySnippet } from "@/components/copy-snippet";
import { InkCard } from "@/components/ink";
import { COINGECKO_MCP_CLAUDE, COINGECKO_MCP_QUICKSTART } from "@/lib/coingecko-mcp-intro";
import { APP_ROUTES } from "@/lib/public-urls";
import type { McpT } from "./mcp-page-model";

export function McpInstallCard({ t, href }: { t: McpT; href: (path: string) => string }) {
  return (
    <InkCard className="mt-3" aria-labelledby="mcp-install-title">
      <h2 id="mcp-install-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("installTitle")}</h2>
      <p className="mt-3 text-sm leading-7 text-cream/85">{t("installLead")}</p>
      <div className="mt-4">
        <CopySnippet
          title={t("installQuickstartLabel")}
          code={COINGECKO_MCP_QUICKSTART}
          copyLabel={t("copy")}
          copiedLabel={t("copied")}
        />
      </div>
      <p className="mt-4 text-sm leading-7 text-cream/85">{t("installClaudeLead")}</p>
      <div className="mt-3">
        <CopySnippet
          title={t("installClaudeLabel")}
          code={COINGECKO_MCP_CLAUDE}
          copyLabel={t("copy")}
          copiedLabel={t("copied")}
        />
      </div>
      <p className="mt-4 text-sm leading-7 text-smoke">{t("installCursorNote")}</p>
      <p className="mt-3 text-sm leading-7 text-cream/85">
        {t("installTokenBefore")}
        <Link href={href(APP_ROUTES.ai)} className="text-cream underline underline-offset-2">{t("installTokenLink")}</Link>
        {t("installTokenAfter")}
      </p>
    </InkCard>
  );
}

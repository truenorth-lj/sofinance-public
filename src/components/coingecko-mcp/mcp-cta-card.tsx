import Link from "next/link";
import { InkCard } from "@/components/ink";
import { COINGECKO_MCP_REPO_URL } from "@/lib/coingecko-mcp-intro";
import { EXTERNAL_LINK_PROPS } from "@/lib/social-links";
import { primaryBtn, secondaryBtn, type McpT } from "./mcp-page-model";

export function McpCtaCard({ t, href }: { t: McpT; href: (path: string) => string }) {
  return (
    <InkCard className="mt-3" aria-labelledby="mcp-cta-title">
      <h2 id="mcp-cta-title" className="text-lg font-semibold tracking-[-0.02em] text-cream">{t("ctaTitle")}</h2>
      <p className="mt-3 text-sm leading-7 text-cream/85">{t("ctaBody")}</p>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <a href={COINGECKO_MCP_REPO_URL} {...EXTERNAL_LINK_PROPS} className={`${primaryBtn} w-full sm:w-auto`}>
          {t("viewOnGithub")}
        </a>
        <Link href={href("/app")} className={`${secondaryBtn} w-full sm:w-auto`}>
          {t("openApp")}
        </Link>
      </div>
    </InkCard>
  );
}

import Link from "next/link";
import { COINGECKO_MCP_DEMO_URL, COINGECKO_MCP_REPO_URL } from "@/lib/coingecko-mcp-intro";
import { EXTERNAL_LINK_PROPS } from "@/lib/social-links";
import { primaryBtn, secondaryBtn, type McpT } from "./mcp-page-model";

export function McpHero({ t, href }: { t: McpT; href: (path: string) => string }) {
  return (
    <header data-testid="mcp-hero" className="px-1 pb-2 pt-8 sm:pt-10">
      <h1 className="max-w-4xl text-[clamp(2rem,4.5vw,3.25rem)] font-medium leading-[1.05] tracking-[-0.045em] text-cream">
        {t("heroTitle")}
      </h1>
      <p className="mt-4 max-w-3xl text-sm leading-6 text-cream/80 sm:text-base sm:leading-7">
        {t("heroPitch")}
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <a href={COINGECKO_MCP_REPO_URL} {...EXTERNAL_LINK_PROPS} className={`${primaryBtn} w-full sm:w-auto`}>
          {t("viewOnGithub")}
        </a>
        <a href={COINGECKO_MCP_DEMO_URL} {...EXTERNAL_LINK_PROPS} className={`${secondaryBtn} w-full sm:w-auto`}>
          {t("watchDemo")}
        </a>
        <Link href={href("/app")} className={`${secondaryBtn} w-full sm:w-auto`}>
          {t("openApp")}
        </Link>
      </div>
    </header>
  );
}

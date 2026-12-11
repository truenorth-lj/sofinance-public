import type { getT } from "@/i18n/server";
import type { CoingeckoMcpToolGroupId } from "@/lib/coingecko-mcp-intro";

export type McpT = ReturnType<typeof getT<"mcp">>;

export const primaryBtn =
  "inline-flex h-12 items-center justify-center rounded-full bg-lemon px-6 text-sm font-semibold text-ink outline-none transition-colors hover:bg-[#fff27f] focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]";
export const secondaryBtn =
  "inline-flex h-12 items-center justify-center rounded-full border border-white/30 px-6 text-sm font-semibold text-cream outline-none transition-colors hover:border-cream focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]";

export const STEPS = [
  { title: "stepMarketTitle", body: "stepMarketBody", credit: true },
  { title: "stepPrepareTitle", body: "stepPrepareBody", credit: false },
  { title: "stepSignTitle", body: "stepSignBody", credit: false },
] as const;

export function groupLabel(t: McpT, id: CoingeckoMcpToolGroupId) {
  switch (id) {
    case "market": return t("groupMarket");
    case "wallet": return t("groupWallet");
    case "open": return t("groupOpen");
    case "add": return t("groupAdd");
    case "reduce": return t("groupReduce");
    case "verify": return t("groupVerify");
  }
}

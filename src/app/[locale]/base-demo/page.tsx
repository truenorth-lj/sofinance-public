import { headers } from "next/headers";
import { BaseDemoPage } from "@/components/base-demo/base-demo-page";
import { stockLpBlocked } from "@/lib/base-stock/geoblock";
import { requestCountry } from "@/lib/request-origin/country";

export const metadata = {
  title: "Base stock pools",
  description: "Compare Aerodrome Slipstream and Uniswap v4 pools for Coinbase tokenized stocks on Base, and prepare an unsigned add-liquidity transaction. Fees not guaranteed. You keep the tokens in your own wallet.",
  robots: { index: false, follow: false },
};

export default async function BaseDemoRoute() {
  const country = requestCountry(await headers())?.country ?? null;
  return <BaseDemoPage txBlocked={stockLpBlocked(country)} />;
}

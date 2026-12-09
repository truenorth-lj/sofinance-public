import { BaseDemoPage } from "@/components/base-demo/base-demo-page";

export const metadata = {
  title: "Base stock pools",
  description: "Compare Aerodrome Slipstream and Uniswap v4 pools for Coinbase tokenized stocks on Base. Fees not guaranteed. You keep the tokens in your own wallet.",
  robots: { index: false, follow: false },
};

export default function BaseDemoRoute() {
  return <BaseDemoPage />;
}

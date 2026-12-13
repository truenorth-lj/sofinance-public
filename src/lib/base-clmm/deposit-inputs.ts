import type { TokenRef } from "@/lib/unified-positions/model";

/** Extra deposit inputs on Base, besides each pool's own two tokens. ETH is wrapped before it is added. */
export const BASE_DEPOSIT_EXTRA_INPUTS: readonly TokenRef[] = Object.freeze([
  Object.freeze({ id: "0x0000000000000000000000000000000000000000", symbol: "ETH", decimals: 18 }),
  Object.freeze({ id: "0x4200000000000000000000000000000000000006", symbol: "WETH", decimals: 18 }),
  Object.freeze({ id: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", decimals: 6 }),
  Object.freeze({ id: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", symbol: "USDT", decimals: 6 }),
]);

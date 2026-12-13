import { defineChain } from "viem";

/** Base mainnet (chainId 8453). Gas is ETH. */
export const BASE_CHAIN_ID = 8453;
export const BASE_PUBLIC_RPC_URL = "https://base-rpc.publicnode.com";
export const BASE_EXPLORER_URL = "https://basescan.org";
/** Multicall3 at the canonical CREATE2 address. */
export const BASE_MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;

export const baseChain = defineChain({
  id: BASE_CHAIN_ID,
  name: "Base",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [BASE_PUBLIC_RPC_URL] } },
  blockExplorers: { default: { name: "Basescan", url: BASE_EXPLORER_URL } },
  contracts: { multicall3: { address: BASE_MULTICALL3_ADDRESS } },
});

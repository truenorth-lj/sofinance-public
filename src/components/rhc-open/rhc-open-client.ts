import { evmClientFor } from "@/lib/dex/evm-client";

/** The Robinhood Chain (4663) Uniswap v4 browser client that every open-panel module reads from. */
export const rhcOpenClient = evmClientFor("uniswap-v4-rhc");

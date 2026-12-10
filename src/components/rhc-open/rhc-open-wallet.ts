import { connectEvmWallet, discoverEvmWallets, ensureRobinhoodChain, WalletRequestError } from "@/lib/rhc-wallet/eip1193";
import type { RhcWallet } from "./rhc-open-model";

/**
 * Connect MetaMask (or the first EIP-6963 wallet), switch/add Robinhood Chain 4663, and return the account. The default
 * for a standalone panel; inside the app the panel is given the shared nav session's `connect` (`useEvmWalletConnection`).
 */
export async function connectRhcWallet(): Promise<RhcWallet> {
  const [first] = await discoverEvmWallets();
  if (!first) throw new WalletRequestError("no-account", "No EVM wallet found. Install MetaMask to continue.");
  const address = await connectEvmWallet(first.provider);
  await ensureRobinhoodChain(first.provider);
  return { provider: first.provider, address, name: first.info.name };
}

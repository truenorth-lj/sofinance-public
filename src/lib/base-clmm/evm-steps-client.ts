import { BASE_CHAIN_ID, guardedWalletRequest, type Eip1193Provider } from "@/lib/rhc-wallet/eip1193";

export type EvmCall = { to: `0x${string}`; data: `0x${string}`; value: string; chainId?: number };

/** Sign and broadcast prepared Base calls, one wallet prompt at a time. Returns the transaction hashes. */
export async function sendEvmCalls(input: {
  provider: Eip1193Provider;
  from: `0x${string}`;
  calls: readonly EvmCall[];
  switchTo?: (chainId: 4663 | 8453) => Promise<void>;
}): Promise<string[]> {
  const hashes: string[] = [];
  for (const call of input.calls) {
    const chainId = call.chainId ?? BASE_CHAIN_ID;
    if (chainId !== 8453 && chainId !== 4663) throw new Error("This transaction is for an unsupported network.");
    if (input.switchTo) await input.switchTo(chainId);
    const value = BigInt(call.value);
    const hash = await guardedWalletRequest(input.provider, "eth_sendTransaction", [{
      from: input.from,
      to: call.to,
      data: call.data,
      value: `0x${value.toString(16)}`,
      chainId: `0x${chainId.toString(16)}`,
    }], chainId === BASE_CHAIN_ID ? "Base" : "Robinhood Chain");
    if (typeof hash !== "string" || !hash.startsWith("0x")) throw new Error("The wallet did not return a transaction hash.");
    hashes.push(hash);
  }
  return hashes;
}

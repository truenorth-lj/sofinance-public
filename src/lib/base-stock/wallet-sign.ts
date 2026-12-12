/** Browser wallet signing for Base Sepolia only. No key is read or stored. */

const BASE_SEPOLIA = 84532;
const BASE_SEPOLIA_HEX = "0x14a34";

type Step = { chainId: number; to: string; data: string };

type Ethereum = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
};

function ethereum(): Ethereum | null {
  const candidate = (globalThis as { ethereum?: Ethereum }).ethereum;
  return candidate && typeof candidate.request === "function" ? candidate : null;
}

export async function signTestnetSteps(steps: readonly Step[]): Promise<string[]> {
  if (steps.length === 0) throw new Error("Nothing to sign.");
  if (steps.some((step) => step.chainId !== BASE_SEPOLIA)) {
    throw new Error("Only a Base Sepolia transaction can be signed here.");
  }
  const provider = ethereum();
  if (!provider) throw new Error("No wallet found in this browser.");
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  const account = Array.isArray(accounts) ? String(accounts[0] ?? "") : "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(account)) throw new Error("The wallet did not return an account.");
  await ensureSepolia(provider);
  const chain = await provider.request({ method: "eth_chainId" });
  if (Number(chain) !== BASE_SEPOLIA) throw new Error("The wallet is not on Base Sepolia.");
  const hashes: string[] = [];
  for (const step of steps) {
    const hash = await provider.request({
      method: "eth_sendTransaction",
      params: [{ from: account, to: step.to, data: step.data, value: "0x0" }],
    });
    if (typeof hash !== "string" || !hash.startsWith("0x")) throw new Error("The wallet did not return a transaction hash.");
    hashes.push(hash);
  }
  return hashes;
}

async function ensureSepolia(provider: Ethereum): Promise<void> {
  const chain = await provider.request({ method: "eth_chainId" });
  if (Number(chain) === BASE_SEPOLIA) return;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BASE_SEPOLIA_HEX }] });
  } catch (error) {
    if ((error as { code?: number }).code !== 4902) throw error;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: BASE_SEPOLIA_HEX,
        chainName: "Base Sepolia",
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: ["https://sepolia.base.org"],
        blockExplorerUrls: ["https://sepolia.basescan.org"],
      }],
    });
  }
}

/** `symbol()` selector. Public Base reads only; this never signs. */
const SYMBOL_DATA = "0x95d89b41";

export const BASE_RPC_URLS = ["https://mainnet.base.org", "https://base.publicnode.com", "https://base.drpc.org"] as const;
const DEFAULT_RPC_URLS = BASE_RPC_URLS;

function printable(bytes: string): string | null {
  const text = Buffer.from(bytes, "hex").toString("utf8").replace(/\0+$/g, "");
  return /^[\x20-\x7e]+$/.test(text) && text.length > 0 ? text : null;
}

export function decodeAbiString(hex: string): string | null {
  const raw = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (!/^[0-9a-fA-F]*$/.test(raw) || raw.length === 0 || raw.length % 2 !== 0) return null;
  if (raw.length >= 128) {
    let length: number;
    try { length = Number(BigInt(`0x${raw.slice(64, 128)}`)); } catch { length = -1; }
    if (Number.isInteger(length) && length >= 1 && length <= 32) {
      const data = raw.slice(128, 128 + length * 2);
      if (data.length === length * 2) {
        const text = printable(data);
        if (text) return text;
      }
    }
  }
  // Some tokens return `symbol()` as bytes32 instead of a dynamic string.
  return raw.length >= 64 ? printable(raw.slice(0, 64)) : null;
}

type RpcResult = { id?: number; result?: unknown; error?: unknown };

/**
 * Read ERC-20 `symbol()` for many addresses in one JSON-RPC batch.
 * `checked` is false when every endpoint failed, so the caller can say the chain read did not run.
 */
export async function readOnchainSymbols(
  addresses: readonly string[],
  fetcher: typeof fetch,
  rpcUrls: readonly string[] = DEFAULT_RPC_URLS,
): Promise<{ symbols: Map<string, string | null>; checked: boolean }> {
  const unique = [...new Set(addresses.map((address) => address.toLowerCase()))];
  const symbols = new Map<string, string | null>();
  if (!unique.length) return { symbols, checked: true };
  const pending = new Set(unique);
  let checked = false;
  for (const url of rpcUrls) {
    const batch = [...pending];
    for (let start = 0; start < batch.length; start += 20) {
      const slice = batch.slice(start, start + 20);
      const body = JSON.stringify(slice.map((address, index) => ({
        jsonrpc: "2.0", id: index, method: "eth_call", params: [{ to: address, data: SYMBOL_DATA }, "latest"],
      })));
      try {
        const response = await fetcher(url, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body,
          signal: AbortSignal.timeout(8_000),
        });
        if (!response.ok) continue;
        const payload = await response.json() as RpcResult | RpcResult[];
        const rows = Array.isArray(payload) ? payload : [payload];
        for (const row of rows) {
          if (typeof row.id !== "number" || !slice[row.id]) continue;
          const decoded = typeof row.result === "string" ? decodeAbiString(row.result) : null;
          symbols.set(slice[row.id]!, decoded);
          if (decoded) pending.delete(slice[row.id]!);
          checked = true;
        }
      } catch {
        // Try the next public endpoint for whatever is still unread.
      }
    }
    if (!pending.size) break;
  }
  return { symbols, checked };
}

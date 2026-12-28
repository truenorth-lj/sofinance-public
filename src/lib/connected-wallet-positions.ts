import { dexDescriptors, fetchDexPositions, positionDescriptorsFor } from "@/lib/dex/client";
import { raydiumPositionSource } from "@/lib/unified-positions/sources/raydium";
import { positionKey } from "@/lib/unified-positions/model";
import { isClosed } from "@/lib/unified-positions/rows";

/** One listed position, enough to tell active from closed and to deep-link Add liquidity. */
export type ConnectedWalletPosition = {
  key: string;
  poolId: string;
  liquidity: string;
};

export type ConnectedWalletPositionsResult = {
  positions: ConnectedWalletPosition[];
  error: string | null;
};

const SCAN_TIMEOUT_MS = 6_000;

function raydiumPositionsFromWallet(body: unknown): ConnectedWalletPosition[] {
  if (!body || typeof body !== "object") return [];
  const positions = (body as { positions?: unknown }).positions;
  if (!Array.isArray(positions)) return [];
  return positions.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const rec = item as Record<string, unknown>;
    if (typeof rec.positionMint !== "string" || !rec.positionMint) return [];
    return [{
      key: positionKey(raydiumPositionSource.id, rec.positionMint),
      poolId: typeof rec.poolId === "string" ? rec.poolId : "",
      liquidity: typeof rec.liquidity === "string" ? rec.liquidity : "1",
    }];
  });
}

async function scanRaydium(owner: string, signal: AbortSignal): Promise<ConnectedWalletPosition[]> {
  const response = await fetch(`/api/wallet?wallet=${encodeURIComponent(owner)}`, {
    cache: "no-store",
    signal,
    headers: { Accept: "application/json" },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error("Wallet scan failed");
  return raydiumPositionsFromWallet(body);
}

/**
 * Read the connected Solana wallet's listed positions (inline Raydium scan plus registry DEXes).
 * A DEX this deployment does not serve is skipped. Any other failure is an error: callers must not
 * treat a failed scan as zero positions.
 */
export async function scanConnectedWalletPositions(owner: string, init: { signal?: AbortSignal } = {}): Promise<ConnectedWalletPositionsResult> {
  const parent = init.signal ?? new AbortController().signal;
  const deadline = new AbortController();
  const signal = AbortSignal.any([parent, deadline.signal]);
  const timer = setTimeout(() => deadline.abort(new DOMException("Position discovery timed out", "TimeoutError")), SCAN_TIMEOUT_MS);
  try {
    const descriptors = positionDescriptorsFor(dexDescriptors.descriptors, "solana-wallet");
    const [raydium, registry] = await Promise.all([
      scanRaydium(owner, signal),
      Promise.all(descriptors.map((descriptor) => fetchDexPositions(descriptor, owner, { signal })
        .then((positions) => positions ?? [])
        .catch((error: unknown) => {
          if (signal.aborted) throw error;
          throw error instanceof Error ? error : new Error(`${descriptor.displayName} positions could not be loaded.`);
        }))),
    ]);
    return {
      positions: [...raydium, ...registry.flat().map((position) => ({
        key: position.key,
        poolId: position.poolId,
        liquidity: position.liquidity,
      }))],
      error: null,
    };
  } catch (error) {
    if (parent.aborted) return { positions: [], error: null };
    return { positions: [], error: error instanceof Error ? error.message : "Positions could not be loaded." };
  } finally {
    clearTimeout(timer);
    deadline.abort();
  }
}

export function activeConnectedPositions(positions: readonly ConnectedWalletPosition[]): ConnectedWalletPosition[] {
  return positions.filter((position) => !isClosed(position));
}
